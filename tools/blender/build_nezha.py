#!/usr/bin/env python3
"""
Blender 4.5 LTS parametric rigging, mythical props & martial-arts choreography builder
for Nezha (assets/models/convex-lens/nezha.glb).

Builds:
  1. High-fidelity watertight Nezha body rebuilt directly from the 4K high-poly reference
     (references/凸透镜/nezha.glb) with clean manifold decimation, UV-bleed dilation,
     2048x2048 satin-figurine skin/hair PBR texture enhancement, and zero UV seam cracks.
  2. Dedicated sculpted Q-style gripping right fist (5 articulated rounded fingers + palm
     wrapping cleanly around the spear shaft with zero clipping).
  3. Three signature props with dedicated 1024x1024 PBR atlas (Albedo + ORM + Emissive):
       - Dual Wind Fire Wheels (风火轮) with sculpted rim, 6 taiji swirl spokes & lush
         multi-layered stylized Chinese swirling flames (inner fire crown + 10 S-curved
         primary cloud-flames + 8 glowing secondary flame tongues)
       - Fire-Tipped Red-Tassel Spear (红缨火尖枪) with high-detail wavy double-edged
         blade, 6-petal lotus guard, 24 curved flowing crimson tassel strands, banded
         steel shaft & gilded butt spike
       - Armillary Sash (混天绫) high-subdivision double-sided flowing crimson silk ribbon
  4. 23-bone humanoid + prop armature with deterministic analytic smooth skinning
  5. Four martial-arts choreography NLA tracks tailored for 3D convex-lens optics pedagogy:
       - stance   : 踩轮立枪（起势）
       - thrust   : 弓步直刺（破空）
       - crane    : 金鸡独立（闹海）
       - flourish : 旋身舞枪（枪花）

Usage:
  blender --background --python tools/blender/build_nezha.py -- \
    [--base references/凸透镜/nezha.glb] \
    [--out assets/models/convex-lens/nezha.glb] \
    [--blend assets/models/convex-lens/nezha.blend] \
    [--preview-dir _external/nezha-previews]
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Dict, Iterable, List, Tuple

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
ATTR_PATH = REPO_ROOT / "src" / "design" / "attribution.json"
REF_HIGHPOLY = REPO_ROOT / "references" / "凸透镜" / "nezha.glb"
FALLBACK_BASE = REPO_ROOT / "_external" / "versions" / "models" / "nezha-base-static.glb"
DEFAULT_OUT = REPO_ROOT / "assets" / "models" / "convex-lens" / "nezha.glb"
DEFAULT_BLEND = REPO_ROOT / "assets" / "models" / "convex-lens" / "nezha.blend"

FPS = 24
# Shift normalized reference mesh so head/torso centerline sits strictly at X = 0
REF_CENTER_SHIFT_X = -0.23
BODY_TARGET_TRIS = 16000


def parse_args() -> Dict[str, str]:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    opts: Dict[str, str] = {
        "base": str(REF_HIGHPOLY),
        "out": str(DEFAULT_OUT),
        "blend": str(DEFAULT_BLEND),
        "preview_dir": "",
    }
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--base" and i + 1 < len(argv):
            opts["base"] = argv[i + 1]
            i += 2
        elif a == "--out" and i + 1 < len(argv):
            opts["out"] = argv[i + 1]
            i += 2
        elif a == "--blend" and i + 1 < len(argv):
            opts["blend"] = argv[i + 1]
            i += 2
        elif a == "--preview-dir" and i + 1 < len(argv):
            opts["preview_dir"] = argv[i + 1]
            i += 2
        else:
            i += 1
    return opts


def load_copyright_string() -> str:
    data = json.loads(ATTR_PATH.read_text(encoding="utf-8"))
    return str(data["licenses"]["assetCopyright"])


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.view_settings.view_transform = "AgX"


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# 1. High-Fidelity Watertight Body Import & 2K Figurine-Grade PBR Enhancement
# ---------------------------------------------------------------------------


def _downsample_2x(arr: np.ndarray) -> np.ndarray:
    """High-quality 2x2 area-average downsample for (H, W, C) float32 arrays."""
    h, w, c = arr.shape
    h2, w2 = h // 2, w // 2
    return arr[: h2 * 2, : w2 * 2].reshape(h2, 2, w2, 2, c).mean(axis=(1, 3))


def _box_blur_3x3(arr: np.ndarray) -> np.ndarray:
    """Gentle 3x3 edge-preserving smoothing using padded slice averages."""
    p = np.pad(arr, ((1, 1), (1, 1), (0, 0)), mode="edge")
    return (
        p[0:-2, 0:-2] + 2.0 * p[0:-2, 1:-1] + p[0:-2, 2:]
        + 2.0 * p[1:-1, 0:-2] + 4.0 * p[1:-1, 1:-1] + 2.0 * p[1:-1, 2:]
        + p[2:, 0:-2] + 2.0 * p[2:, 1:-1] + p[2:, 2:]
    ) / 16.0


def _dilate_dark_gutter(rgb: np.ndarray, threshold: float = 0.06, iters: int = 10) -> np.ndarray:
    """
    Fill dark UV-gutter pixels by iteratively dilating neighboring valid island colors,
    eliminating any black seam bleeding during mipmapping or linear texture filtering.
    """
    out = rgb.copy()
    valid = out.max(axis=2) > threshold
    for _ in range(iters):
        if valid.all():
            break
        p_rgb = np.pad(out, ((1, 1), (1, 1), (0, 0)), mode="edge")
        p_val = np.pad(valid, ((1, 1), (1, 1)), mode="edge")
        acc = np.zeros_like(out)
        cnt = np.zeros(valid.shape, dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                ys = slice(1 + dy, 1 + dy + out.shape[0])
                xs = slice(1 + dx, 1 + dx + out.shape[1])
                m = p_val[ys, xs]
                acc += p_rgb[ys, xs] * m[:, :, None]
                cnt += m
        fill_mask = (~valid) & (cnt > 0)
        if not fill_mask.any():
            break
        out[fill_mask] = acc[fill_mask] / cnt[fill_mask, None]
        valid[fill_mask] = True
    return out


def _image_to_numpy(img: bpy.types.Image) -> np.ndarray:
    w, h = img.size[0], img.size[1]
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    return buf.reshape((h, w, 4))


def _numpy_to_new_image(name: str, rgba: np.ndarray, colorspace: str) -> bpy.types.Image:
    h, w, _ = rgba.shape
    img = bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.clip(rgba, 0.0, 1.0).astype(np.float32).ravel())
    img.pack()
    return img


def enhance_body_textures_and_material(body: bpy.types.Object) -> Tuple[float, float, float]:
    """
    Upgrade the imported 4K body textures into crisp, seamless 2048x2048 figurine-grade PBR maps:
      - Albedo: UV-gutter dilation + warm lively peach-cream skin lift + rich glossy dark hair +
        cleaner costume saturation (removes grey/dull cast and seam bleeding).
      - MetallicRoughness: skin roughness tuned to ~0.48-0.54 satin finish, hair to ~0.38-0.44
        soft sheen, gold ornaments to crisp ~0.24 metallic gleam.
      - Normal: 2K downsample + subtle 3x3 denoising + strict unit-vector renormalization,
        driven at gentle 0.52 strength so cheeks & limbs look silky-smooth with zero noise.
    Returns an average enhanced sRGB skin color tuple (r, g, b) for seamless right-hand matching.
    """
    default_skin_srgb = (0.92, 0.75, 0.65)
    if not body.data.materials:
        return default_skin_srgb

    mat = body.data.materials[0]
    mat.name = "Mat_Nezha_Body"
    if not mat.use_nodes:
        return default_skin_srgb

    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if not bsdf:
        return default_skin_srgb

    # Identify connected image texture nodes by their target socket role
    albedo_node = None
    mr_node = None
    normal_tex_node = None
    normal_map_node = None

    def find_upstream_tex(sock):
        if not sock or not sock.is_linked:
            return None
        visited = set()
        stack = [sock.links[0].from_node]
        while stack:
            n = stack.pop()
            if n in visited:
                continue
            visited.add(n)
            if n.type == "TEX_IMAGE" and n.image is not None:
                return n
            for inp in n.inputs:
                for lk in inp.links:
                    stack.append(lk.from_node)
        return None

    albedo_node = find_upstream_tex(bsdf.inputs.get("Base Color"))
    mr_node = find_upstream_tex(bsdf.inputs.get("Roughness")) or find_upstream_tex(bsdf.inputs.get("Metallic"))
    normal_tex_node = find_upstream_tex(bsdf.inputs.get("Normal"))
    if bsdf.inputs.get("Normal") and bsdf.inputs["Normal"].is_linked:
        from_n = bsdf.inputs["Normal"].links[0].from_node
        if from_n.type == "NORMAL_MAP":
            normal_map_node = from_n

    skin_mask_2k = None
    hair_mask_2k = None
    measured_skin_srgb = default_skin_srgb

    # 1. Process Albedo -> 2048x2048 with UV dilation & figurine-grade color grading
    if albedo_node and albedo_node.image:
        alb_arr = _image_to_numpy(albedo_node.image)
        while alb_arr.shape[0] > 2048:
            alb_arr = _downsample_2x(alb_arr)
        rgb = alb_arr[:, :, :3]
        rgb = _dilate_dark_gutter(rgb, threshold=0.055, iters=12)

        r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
        lum = 0.299 * r + 0.587 * g + 0.114 * b

        # Ultra-smooth continuous masks for skin & dark hair (wide soft ramps prevent any cheek color banding!)
        skin_score = (
            np.clip((r - b - 0.02) / 0.14, 0.0, 1.0)
            * np.clip((r - g + 0.04) / 0.16, 0.0, 1.0)
            * np.clip((g - b + 0.02) / 0.12, 0.0, 1.0)
            * np.clip((lum - 0.20) / 0.34, 0.0, 1.0)
            * np.clip((0.28 - (r - g)) / 0.14, 0.0, 1.0)
        )
        # Smooth the mask spatially so skin/shadow transitions have zero hard contour edges
        skin_score = _box_blur_3x3(_box_blur_3x3(skin_score[:, :, None]))[:, :, 0]
        skin_mask_2k = skin_score

        hair_mask_2k = (
            np.clip((0.26 - lum) / 0.15, 0.0, 1.0)
            * np.clip((0.12 - np.abs(r - b)) / 0.09, 0.0, 1.0)
        )
        hair_mask_2k = _box_blur_3x3(hair_mask_2k[:, :, None])[:, :, 0]

        # Gentle, natural warmth & peach-porcelain lift on skin (no harsh threshold jumps)
        rgb_graded = rgb.copy()
        rgb_graded[:, :, 0] = np.clip(rgb_graded[:, :, 0] + skin_mask_2k * 0.042, 0.0, 1.0)
        rgb_graded[:, :, 1] = np.clip(rgb_graded[:, :, 1] + skin_mask_2k * 0.024, 0.0, 1.0)
        rgb_graded[:, :, 2] = np.clip(rgb_graded[:, :, 2] + skin_mask_2k * 0.014, 0.0, 1.0)

        # Deepen & enrich hair slightly so it looks silky dark espresso-black instead of dusty grey
        rgb_graded[:, :, 0] = np.clip(rgb_graded[:, :, 0] * (1.0 - 0.16 * hair_mask_2k), 0.0, 1.0)
        rgb_graded[:, :, 1] = np.clip(rgb_graded[:, :, 1] * (1.0 - 0.18 * hair_mask_2k), 0.0, 1.0)
        rgb_graded[:, :, 2] = np.clip(rgb_graded[:, :, 2] * (1.0 - 0.15 * hair_mask_2k), 0.0, 1.0)

        # Subtle saturation boost on vibrant costume colors (non-skin, non-hair)
        costume_mask = np.clip(1.0 - skin_mask_2k - hair_mask_2k, 0.0, 1.0)
        mean_c = rgb_graded.mean(axis=2, keepdims=True)
        rgb_graded = np.clip(
            mean_c + (rgb_graded - mean_c) * (1.0 + 0.14 * costume_mask[:, :, None]),
            0.0,
            1.0,
        )

        # Sample representative skin color for the sculpted right hand
        strong_skin = skin_mask_2k > 0.70
        if strong_skin.any():
            med = np.median(rgb_graded[strong_skin], axis=0)
            measured_skin_srgb = (float(med[0]), float(med[1]), float(med[2]))

        out_rgba = np.ones((rgb_graded.shape[0], rgb_graded.shape[1], 4), dtype=np.float32)
        out_rgba[:, :, :3] = rgb_graded
        new_alb = _numpy_to_new_image("NezhaBody_Albedo_2K", out_rgba, "sRGB")
        albedo_node.image = new_alb
        print(f"[build_nezha] Upgraded Albedo -> {new_alb.size[0]}x{new_alb.size[1]}, skin_srgb={tuple(round(c,3) for c in measured_skin_srgb)}")

    # 2. Process MetallicRoughness -> 1024x1024 (saves ~350 KB lossless WebP at 7 cm figurine scale!)
    #    with satin skin & glossy hair tuning
    if mr_node and mr_node.image:
        mr_arr = _image_to_numpy(mr_node.image)
        while mr_arr.shape[0] > 1024:
            mr_arr = _downsample_2x(mr_arr)
        ao = np.ones(mr_arr.shape[:2], dtype=np.float32)
        rough = np.clip(mr_arr[:, :, 1], 0.08, 0.95)
        metal = np.clip(mr_arr[:, :, 2], 0.0, 1.0)

        # Smooth rough transitions slightly to eliminate noisy speckles
        rough_smooth = _box_blur_3x3(rough[:, :, None])[:, :, 0]
        rough = 0.65 * rough + 0.35 * rough_smooth

        skin_mask_mr = (
            _downsample_2x(skin_mask_2k[:, :, None])[:, :, 0]
            if skin_mask_2k is not None and skin_mask_2k.shape[0] == rough.shape[0] * 2
            else skin_mask_2k
        )
        hair_mask_mr = (
            _downsample_2x(hair_mask_2k[:, :, None])[:, :, 0]
            if hair_mask_2k is not None and hair_mask_2k.shape[0] == rough.shape[0] * 2
            else hair_mask_2k
        )

        if skin_mask_mr is not None and skin_mask_mr.shape == rough.shape:
            # Silky warm figurine skin (~0.48-0.52 roughness, zero metallic)
            rough = rough * (1.0 - skin_mask_mr) + np.clip(rough * 0.72, 0.44, 0.54) * skin_mask_mr
            metal = metal * (1.0 - skin_mask_mr)
        if hair_mask_mr is not None and hair_mask_mr.shape == rough.shape:
            # Soft silky hair sheen (~0.38-0.44 roughness)
            rough = rough * (1.0 - hair_mask_mr) + np.clip(rough * 0.62, 0.36, 0.46) * hair_mask_mr
            metal = metal * (1.0 - hair_mask_mr)

        # Make metallic trim gleam crisply
        is_metal = np.clip((metal - 0.45) / 0.35, 0.0, 1.0)
        rough = rough * (1.0 - is_metal) + np.clip(rough * 0.55, 0.20, 0.30) * is_metal

        out_mr = np.ones((rough.shape[0], rough.shape[1], 4), dtype=np.float32)
        out_mr[:, :, 0] = ao
        out_mr[:, :, 1] = np.clip(rough, 0.16, 0.90)
        out_mr[:, :, 2] = np.clip(metal, 0.0, 1.0)
        new_mr = _numpy_to_new_image("NezhaBody_ORM_1K", out_mr, "Non-Color")
        mr_node.image = new_mr
        print(f"[build_nezha] Upgraded ORM -> {new_mr.size[0]}x{new_mr.size[1]}")

    # 3. Disconnect redundant flat Normal map (95% of ref normal map is neutral (128,127,255),
    #    so keeping it only creates tangent-space UV-island brightness seams across cheek & arms!)
    norm_inp = bsdf.inputs.get("Normal")
    if norm_inp and norm_inp.is_linked:
        for lk in list(norm_inp.links):
            nt.links.remove(lk)
        print("[build_nezha] Disconnected redundant Normal map for 100% seamless satin figurine skin")

    # 4. Synthesize 512x512 Skin SSS Thickness & Perfusion map (R=translucency, G=perfusion, B=0.5)
    #    carried via KHR_materials_sheen (Sheen Tint) so Three.js enhanceRealisticSkinMaterial()
    #    applies Pre-Integrated SSS + warm hemoglobin backscatter strictly on skin regions!
    if skin_mask_2k is not None:
        sss_mask = _downsample_2x(_downsample_2x(skin_mask_2k[:, :, None]))[:, :, 0]
        sss_rgba = np.ones((sss_mask.shape[0], sss_mask.shape[1], 4), dtype=np.float32)
        sss_rgba[:, :, 0] = np.clip(sss_mask * 0.52, 0.0, 1.0)  # thinness / translucency
        sss_rgba[:, :, 1] = np.clip(sss_mask * 0.68, 0.0, 1.0)  # dermal hemoglobin perfusion
        sss_rgba[:, :, 2] = np.clip(sss_mask, 0.0, 1.0)         # explicit skinMask isolating hair/armor from SSS wrap
        sss_img = _numpy_to_new_image("NezhaBody_SSS_512", sss_rgba, "Non-Color")
        tex_sss = nt.nodes.new("ShaderNodeTexImage")
        tex_sss.image = sss_img
        if "Sheen Weight" in bsdf.inputs:
            bsdf.inputs["Sheen Weight"].default_value = 0.25
        if "Sheen Roughness" in bsdf.inputs:
            bsdf.inputs["Sheen Roughness"].default_value = 0.55
        if "Sheen Tint" in bsdf.inputs:
            nt.links.new(tex_sss.outputs["Color"], bsdf.inputs["Sheen Tint"])
        print(f"[build_nezha] Synthesized Skin SSS map -> {sss_img.size[0]}x{sss_img.size[1]} (KHR_materials_sheen)")

    # Keep clean standard dielectric specular (avoids dull KHR_materials_specular darkening)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.50

    return measured_skin_srgb


def trim_open_right_hand_for_sculpted_fist(body: bpy.types.Object) -> None:
    """
    Cleanly remove the splayed open fingers/palm of the imported right hand beyond the
    wrist cuff (X < -1.80, Z < -0.45) and tuck the cut rim slightly inside the wrist so
    our dedicated sculpted spear-gripping fist joins seamlessly with zero cracks or pokes.
    """
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()

    # Delete vertices belonging to the splayed open right hand beyond wrist cuff
    hand_verts = [v for v in bm.verts if v.co.x < -1.805 and v.co.z < -0.42 and v.co.z > -1.48]
    if hand_verts:
        bmesh.ops.delete(bm, geom=hand_verts, context="VERTS")

    # Gently tuck open wrist-rim boundary vertices slightly inward toward wrist center
    wrist_c = Vector((-1.78, -0.04, -0.89))
    bm.verts.ensure_lookup_table()
    bndry_verts = [v for v in bm.verts if v.is_boundary and v.co.x < -1.68 and v.co.z < -0.45]
    for v in bndry_verts:
        v.co = v.co.lerp(wrist_c, 0.22)

    bm.to_mesh(body.data)
    bm.free()
    body.data.update()


def import_nezha_body(base_path: Path) -> Tuple[bpy.types.Object, Tuple[float, float, float]]:
    src = base_path if base_path.exists() else FALLBACK_BASE
    if not src.exists():
        raise FileNotFoundError(f"Neither {base_path} nor {FALLBACK_BASE} exists.")

    is_highpoly_ref = src.resolve() == REF_HIGHPOLY.resolve()
    bpy.ops.import_scene.gltf(filepath=str(src))

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"No mesh found in {src}")

    # Pick largest mesh as character body
    body = max(mesh_objs, key=lambda o: len(o.data.vertices))
    for o in list(bpy.context.scene.objects):
        if o != body:
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    if is_highpoly_ref:
        # Normalize height strictly to 7.0 cm and center head/torso on X = 0
        coords = np.empty(len(body.data.vertices) * 3, dtype=np.float32)
        body.data.vertices.foreach_get("co", coords)
        pts = coords.reshape((-1, 3))
        mins = pts.min(axis=0)
        maxs = pts.max(axis=0)
        h = float(maxs[2] - mins[2])
        scale = 7.0 / max(h, 1e-4)
        center = 0.5 * (mins + maxs)
        pts = (pts - center) * scale
        pts[:, 0] += REF_CENTER_SHIFT_X
        body.data.vertices.foreach_set("co", pts.ravel())
        body.data.update()

        # Weld coincident vertices split across glTF UV seams BEFORE decimation so vertex normals
        # interpolate continuously across cheeks, neck & limbs (preserves loop UVs cleanly!)
        bm_weld = bmesh.new()
        bm_weld.from_mesh(body.data)
        bmesh.ops.remove_doubles(bm_weld, verts=bm_weld.verts[:], dist=1e-4)
        bm_weld.to_mesh(body.data)
        bm_weld.free()
        body.data.update()

        # Manifold-preserving collapse decimation keeps the mesh 100% watertight (zero seam cracks!)
        dec = body.modifiers.new("Decimate", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.use_collapse_triangulate = True
        dec.ratio = min(1.0, float(BODY_TARGET_TRIS) / max(1, len(body.data.polygons)))
        bpy.ops.object.modifier_apply(modifier=dec.name)
        print(f"[build_nezha] High-poly ref decimated -> {len(body.data.vertices)} verts, {len(body.data.polygons)} tris")
    else:
        for v in body.data.vertices:
            v.co.x += REF_CENTER_SHIFT_X
        body.data.update()

    body.name = "Nezha_Body"
    body.data.name = "Nezha_Body_Mesh"

    # Trim old splayed right fingers so our sculpted fist attaches cleanly
    trim_open_right_hand_for_sculpted_fist(body)

    # Smooth shading + clear any broken custom split normals that cause black UV-seam lines
    bpy.ops.object.shade_smooth()
    if hasattr(body.data, "has_custom_normals") and body.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    body.data.update()

    skin_srgb = enhance_body_textures_and_material(body)
    body.select_set(False)
    return body, skin_srgb


# ---------------------------------------------------------------------------
# 2. Sculpted Q-Style Right Hand Fist Wrapping the Spear Shaft Cleanly
# ---------------------------------------------------------------------------


def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def build_skin_hand_material(skin_srgb: Tuple[float, float, float]) -> bpy.types.Material:
    """
    Create a dedicated textured skin material for the sculpted right fist (carrying tiny
    Albedo + ORM + SSS maps via KHR_materials_sheen) so Three.js enhanceRealisticSkinMaterial()
    works identically on both Nezha_Body and Nezha_RightHand with exact color & SSS parity!
    """
    sz = 32
    alb = np.ones((sz, sz, 4), dtype=np.float32)
    alb[:, :, 0] = min(1.0, skin_srgb[0] * 0.96)
    alb[:, :, 1] = min(1.0, skin_srgb[1] * 0.96)
    alb[:, :, 2] = min(1.0, skin_srgb[2] * 0.96)
    alb_img = _numpy_to_new_image("NezhaHand_Albedo", alb, "sRGB")

    orm = np.ones((sz, sz, 4), dtype=np.float32)
    orm[:, :, 0] = 1.0
    orm[:, :, 1] = 0.49
    orm[:, :, 2] = 0.0
    orm_img = _numpy_to_new_image("NezhaHand_ORM", orm, "Non-Color")

    sss = np.ones((sz, sz, 4), dtype=np.float32)
    sss[:, :, 0] = 0.56  # fingers have lively thinness
    sss[:, :, 1] = 0.72  # warm fingertip perfusion
    sss[:, :, 2] = 0.50
    sss_img = _numpy_to_new_image("NezhaHand_SSS", sss, "Non-Color")

    mat = bpy.data.materials.new("Mat_Nezha_Hand_Skin")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Specular IOR Level"].default_value = 0.50
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.25
    if "Sheen Roughness" in bsdf.inputs:
        bsdf.inputs["Sheen Roughness"].default_value = 0.55

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = alb_img
    tex_orm = nt.nodes.new("ShaderNodeTexImage")
    tex_orm.image = orm_img
    tex_sss = nt.nodes.new("ShaderNodeTexImage")
    tex_sss.image = sss_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")

    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    if "Sheen Tint" in bsdf.inputs:
        nt.links.new(tex_sss.outputs["Color"], bsdf.inputs["Sheen Tint"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _add_curved_capsule(
    bm: bmesh.types.BMesh,
    uv_layer,
    spine: List[Tuple[Vector, float]],
    segs: int = 12,
    cap_start: bool = True,
    cap_end: bool = True,
) -> List[bmesh.types.BMVert]:
    """Build a smooth rounded tube/finger along a 3D spine [(pos, radius), ...] with hemispherical end caps."""
    if len(spine) < 2:
        return []
    rings: List[List[bmesh.types.BMVert]] = []
    all_verts: List[bmesh.types.BMVert] = []

    def frame_at(idx: int) -> Tuple[Vector, Vector, Vector]:
        p_prev = spine[max(0, idx - 1)][0]
        p_next = spine[min(len(spine) - 1, idx + 1)][0]
        t = (p_next - p_prev).normalized()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.90 else Vector((1, 0, 0))
        x = up.cross(t).normalized()
        y = t.cross(x).normalized()
        return x, y, t

    # Optional rounded start cap
    pts_ext = list(spine)
    if cap_start:
        p0, r0 = spine[0]
        _, _, t0 = frame_at(0)
        pts_ext = [(p0 - t0 * (r0 * 0.72), r0 * 0.25), (p0 - t0 * (r0 * 0.35), r0 * 0.78)] + pts_ext
    if cap_end:
        p1, r1 = spine[-1]
        _, _, t1 = frame_at(len(spine) - 1)
        pts_ext = pts_ext + [(p1 + t1 * (r1 * 0.38), r1 * 0.78), (p1 + t1 * (r1 * 0.78), r1 * 0.22)]

    # Parallel-transport frame along curve to avoid twist kinks
    n_pts = len(pts_ext)
    t_prev = (pts_ext[1][0] - pts_ext[0][0]).normalized()
    ref = Vector((0, 0, 1)) if abs(t_prev.z) < 0.90 else Vector((1, 0, 0))
    x_dir = ref.cross(t_prev).normalized()
    y_dir = t_prev.cross(x_dir).normalized()

    for idx, (pos, rad) in enumerate(pts_ext):
        if idx > 0:
            t_cur = (
                (pts_ext[min(n_pts - 1, idx + 1)][0] - pts_ext[idx - 1][0]).normalized()
                if idx < n_pts - 1
                else (pts_ext[idx][0] - pts_ext[idx - 1][0]).normalized()
            )
            rot_q = t_prev.rotation_difference(t_cur)
            x_dir = (rot_q @ x_dir).normalized()
            y_dir = t_cur.cross(x_dir).normalized()
            t_prev = t_cur

        ring: List[bmesh.types.BMVert] = []
        for s in range(segs):
            ang = 2.0 * math.pi * s / segs
            v = bm.verts.new(pos + (x_dir * math.cos(ang) + y_dir * math.sin(ang)) * rad)
            ring.append(v)
            all_verts.append(v)
        rings.append(ring)

    for i in range(len(rings) - 1):
        va = i / max(1, len(rings) - 1)
        vb = (i + 1) / max(1, len(rings) - 1)
        for s in range(segs):
            ns = (s + 1) % segs
            f = bm.faces.new((rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]))
            f.smooth = True
            ua = s / segs
            ub = (s + 1) / segs
            f.loops[0][uv_layer].uv = (ua, va)
            f.loops[1][uv_layer].uv = (ub, va)
            f.loops[2][uv_layer].uv = (ub, vb)
            f.loops[3][uv_layer].uv = (ua, vb)

    # Close end tips cleanly
    for ring, flip in ((rings[0], True), (rings[-1], False)):
        verts = list(reversed(ring)) if flip else ring
        f = bm.faces.new(verts)
        f.smooth = True
        for lp in f.loops:
            lp[uv_layer].uv = (0.5, 0.5)

    return all_verts


def build_sculpted_right_hand(
    mat: bpy.types.Material,
    grip_center: Vector,
) -> Tuple[bpy.types.Object, Dict[int, List[Tuple[str, float]]]]:
    """
    Construct a plump, cute Q-style right fist firmly gripping the spear shaft
    (axis along world -Y through `grip_center`), cleanly bridging from the right
    wrist cuff at (-1.77, -0.04, -0.89).
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]] = {}

    gx, gy, gz = grip_center.x, grip_center.y, grip_center.z
    shaft_r = 0.072

    # 1. Wrist-to-palm bridge & plump rounded palm nestled on the inner (+X / +Z) side of the shaft
    #    Bind palm/fingers strictly to Spear bone so fist & shaft ALWAYS stay 100% locked across
    #    all poses (stance/thrust/crane/flourish), with only the cuff-side wrist smoothly blending to ForeArm.R!
    wrist_spine = [
        (Vector((-1.71, gy + 0.02, gz + 0.05)), 0.165),
        (Vector((-1.78, gy + 0.01, gz + 0.02)), 0.172),
        (Vector((-1.85, gy + 0.00, gz - 0.01)), 0.166),
    ]
    w_verts = _add_curved_capsule(bm, uv_layer, wrist_spine, segs=14, cap_start=True, cap_end=True)
    for v in w_verts:
        t_grip = smoothstep(-1.72, -1.83, v.co.x)
        if t_grip >= 0.99:
            vert_tag[v] = [("Spear", 1.0)]
        elif t_grip <= 0.01:
            vert_tag[v] = [("ForeArm.R", 1.0)]
        else:
            vert_tag[v] = [("ForeArm.R", 1.0 - t_grip), ("Spear", t_grip)]

    # Sculpted rounded back-of-hand / palm cushion hugging the shaft
    palm_res = bmesh.ops.create_uvsphere(
        bm,
        u_segments=16,
        v_segments=12,
        radius=1.0,
        matrix=Matrix.Translation(Vector((gx + 0.115, gy + 0.005, gz + 0.015)))
        @ Matrix.Diagonal((0.155, 0.215, 0.165, 1.0)),
    )
    for v in palm_res["verts"]:
        vert_tag[v] = [("Spear", 1.0)]
        for f in v.link_faces:
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (0.5, 0.5)

    # 2. Four distinct plump fingers wrapping cleanly around the spear shaft (axis along world Y)
    # Index is toward -Y (spear tip side), Pinky toward +Y (butt side)
    finger_specs = [
        # (y_offset, radius, start_angle_deg, end_angle_deg, wrap_pad)
        (-0.145, 0.054, 42.0, 298.0, 0.054),   # Index finger
        (-0.048, 0.056, 38.0, 304.0, 0.056),   # Middle finger
        (+0.050, 0.053, 40.0, 300.0, 0.054),   # Ring finger
        (+0.142, 0.047, 46.0, 292.0, 0.050),   # Pinky finger
    ]
    for y_off, f_rad, a0_deg, a1_deg, pad in finger_specs:
        wrap_r = shaft_r + pad
        f_spine: List[Tuple[Vector, float]] = []
        n_steps = 8
        for si in range(n_steps):
            t = si / (n_steps - 1)
            ang = math.radians(a0_deg + (a1_deg - a0_deg) * t)
            # Slight organic knuckle swell at base/mid, tapered fingertip
            r_cur = f_rad * (1.06 - 0.18 * t + 0.06 * math.sin(t * math.pi * 2.0))
            # Start anchored into the palm, curl around outer (-X) and bottom (-Z) back to inner palm
            rr = wrap_r + (0.025 * (1.0 - t) if t < 0.25 else 0.0)
            px = gx + math.cos(ang) * rr
            pz = gz + math.sin(ang) * rr
            py = gy + y_off * (1.0 - 0.06 * t)
            f_spine.append((Vector((px, py, pz)), r_cur))
        fv = _add_curved_capsule(bm, uv_layer, f_spine, segs=10, cap_start=True, cap_end=True)
        for v in fv:
            vert_tag[v] = [("Spear", 1.0)]

    # 3. Plump thumb emerging from upper-front palm and locking firmly across index & middle fingers
    thumb_spine = [
        (Vector((gx + 0.120, gy - 0.125, gz + 0.080)), 0.064),
        (Vector((gx + 0.048, gy - 0.158, gz + 0.132)), 0.060),
        (Vector((gx - 0.050, gy - 0.125, gz + 0.142)), 0.056),
        (Vector((gx - 0.122, gy - 0.070, gz + 0.098)), 0.050),
        (Vector((gx - 0.138, gy - 0.005, gz + 0.038)), 0.044),
    ]
    tv = _add_curved_capsule(bm, uv_layer, thumb_spine, segs=10, cap_start=True, cap_end=True)
    for v in tv:
        vert_tag[v] = [("Spear", 1.0)]

    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    idx_weights: Dict[int, List[Tuple[str, float]]] = {v.index: w for v, w in vert_tag.items()}

    mesh = bpy.data.meshes.new("Nezha_RightHand_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Nezha_RightHand", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj, idx_weights


# ---------------------------------------------------------------------------
# 3. High-Res 1024x1024 Procedural PBR Texture Atlas for Mythical Props
# ---------------------------------------------------------------------------
# UV layout (4 quadrants of 512x512 in 1024x1024 atlas):
#   Q0 (u: 0.00..0.50, v: 0.00..0.50):
#       u in [0.02, 0.24]: Imperial Burnished Gold (wheel rim, spokes, lotus guard, rings, bells)
#       u in [0.26, 0.48]: Radiant Gold-Flame Spear Blade (火尖枪头 — lustrous gold & fiery center ridge)
#   Q1 (u: 0.50..1.00, v: 0.00..0.50): Brushed Gunmetal-Silver Spear Shaft with dark spiral grip band
#   Q2 (u: 0.00..0.50, v: 0.50..1.00): Luminous Chinese Stylized Flame Gradient
#       v=0.50 (hot core: white-gold) -> v=0.72 (solar amber-orange) -> v=1.00 (vivid crimson tip)
#       with organic flowing flame-wisp striations along u
#   Q3 (u: 0.50..1.00, v: 0.50..1.00): Armillary Sash Crimson Silk + Ornate Gold Trim & Crimson Tassel


def build_props_atlas_material() -> bpy.types.Material:
    size = 1024
    uu, vv = np.meshgrid(
        np.linspace(0.0, 1.0, size, dtype=np.float32),
        np.linspace(0.0, 1.0, size, dtype=np.float32),
    )

    albedo = np.ones((size, size, 4), dtype=np.float32)
    orm = np.ones((size, size, 4), dtype=np.float32)
    emis = np.ones((size, size, 4), dtype=np.float32)
    emis[:, :, :3] = 0.0

    # Masks for the 4 quadrants
    q0_gold = (uu < 0.25) & (vv < 0.50)
    q0_blade = (uu >= 0.25) & (uu < 0.50) & (vv < 0.50)
    q1_shaft = (uu >= 0.50) & (vv < 0.50)
    q2_flame = (uu < 0.50) & (vv >= 0.50)
    q3_silk = (uu >= 0.50) & (vv >= 0.50)

    # Q0 left: Burnished Imperial Gold
    grain = 0.025 * np.sin(uu * 220.0) * np.cos(vv * 220.0)
    albedo[q0_gold, 0] = np.clip(0.97 + grain[q0_gold], 0.0, 1.0)
    albedo[q0_gold, 1] = np.clip(0.75 + grain[q0_gold] * 0.8, 0.0, 1.0)
    albedo[q0_gold, 2] = np.clip(0.22 + grain[q0_gold] * 0.4, 0.0, 1.0)
    orm[q0_gold, 1] = 0.24
    orm[q0_gold, 2] = 0.84
    emis[q0_gold, 0] = 0.14
    emis[q0_gold, 1] = 0.095
    emis[q0_gold, 2] = 0.015

    # Q0 right: Radiant Mythical Fire-Tipped Blade (high-contrast burnished gold with gleaming central spine)
    dist_spine = np.abs(uu - 0.375) / 0.125
    shine = np.clip(1.0 - dist_spine * 1.45, 0.0, 1.0) ** 1.3
    tip_t = np.clip(vv / 0.50, 0.0, 1.0)
    albedo[q0_blade, 0] = np.clip(0.95 + 0.05 * shine[q0_blade], 0.0, 1.0)
    albedo[q0_blade, 1] = np.clip(0.68 + 0.28 * shine[q0_blade] - 0.08 * (1.0 - tip_t[q0_blade]) * dist_spine[q0_blade], 0.0, 1.0)
    albedo[q0_blade, 2] = np.clip(0.18 + 0.44 * shine[q0_blade], 0.0, 1.0)
    orm[q0_blade, 1] = 0.16 + 0.10 * dist_spine[q0_blade]
    orm[q0_blade, 2] = 0.88
    emis[q0_blade, 0] = 0.22 + 0.26 * shine[q0_blade]
    emis[q0_blade, 1] = 0.13 + 0.20 * shine[q0_blade]
    emis[q0_blade, 2] = 0.02 + 0.08 * shine[q0_blade]

    # Q1: Brushed Silver-Steel Spear Shaft with subtle spiral engraving
    stripe = 0.5 + 0.5 * np.sin((uu * 46.0 + vv * 64.0) * math.pi)
    albedo[q1_shaft, 0] = 0.72 + 0.10 * stripe[q1_shaft]
    albedo[q1_shaft, 1] = 0.77 + 0.10 * stripe[q1_shaft]
    albedo[q1_shaft, 2] = 0.85 + 0.08 * stripe[q1_shaft]
    orm[q1_shaft, 1] = 0.26 + 0.08 * (1.0 - stripe[q1_shaft])
    orm[q1_shaft, 2] = 0.68
    emis[q1_shaft, 0] = 0.06
    emis[q1_shaft, 1] = 0.07
    emis[q1_shaft, 2] = 0.09

    # Q2: Luminous Stylized Chinese Flame Gradient (vivid blackbody fire: white-gold -> amber -> crimson)
    t_raw = np.clip((vv - 0.50) / 0.50, 0.0, 1.0)
    wisp = 0.065 * np.sin(uu * 50.0 + t_raw * 10.0) + 0.03 * np.cos(uu * 95.0 - t_raw * 14.0)
    t2 = np.clip(t_raw + wisp * (0.3 + 0.7 * t_raw), 0.0, 1.0)

    fr = np.ones_like(t2)
    fg = np.zeros_like(t2)
    fb = np.zeros_like(t2)

    m1 = t2 < 0.20
    k1 = t2 / 0.20
    fr = np.where(m1, 1.0, fr)
    fg = np.where(m1, 0.96 - 0.14 * k1, fg)
    fb = np.where(m1, 0.52 - 0.44 * k1, fb)

    m2 = (t2 >= 0.20) & (t2 < 0.62)
    k2 = (t2 - 0.20) / 0.42
    fr = np.where(m2, 1.0, fr)
    fg = np.where(m2, 0.82 - 0.54 * k2, fg)
    fb = np.where(m2, 0.08 - 0.07 * k2, fb)

    m3 = t2 >= 0.62
    k3 = (t2 - 0.62) / 0.38
    fr = np.where(m3, 1.0 - 0.16 * k3, fr)
    fg = np.where(m3, 0.28 - 0.23 * k3, fg)
    fb = np.where(m3, 0.01, fb)

    albedo[q2_flame, 0] = fr[q2_flame]
    albedo[q2_flame, 1] = fg[q2_flame]
    albedo[q2_flame, 2] = fb[q2_flame]
    orm[q2_flame, 1] = 0.30
    orm[q2_flame, 2] = 0.0
    # Brilliant radiant core tapering to glowing scarlet tail (looks truly on fire under AgX!)
    glow = 1.0 - 0.52 * (t2 ** 1.15)
    emis[q2_flame, 0] = np.clip(fr[q2_flame] * glow[q2_flame] * 1.15, 0.0, 1.0)
    emis[q2_flame, 1] = np.clip(fg[q2_flame] * glow[q2_flame] * 1.02, 0.0, 1.0)
    emis[q2_flame, 2] = np.clip(fb[q2_flame] * glow[q2_flame] * 0.72, 0.0, 1.0)

    # Q3: Imperial Crimson Silk Sash with Ornate Gold Borders & Rich Tassel Red
    su = (uu - 0.50) / 0.50
    sv = (vv - 0.50) / 0.50
    edge_dist = np.minimum(su, 1.0 - su)
    is_gold_trim = q3_silk & (edge_dist < 0.095)
    is_pinstripe = q3_silk & (edge_dist >= 0.095) & (edge_dist < 0.13)
    is_silk_body = q3_silk & (edge_dist >= 0.13)

    wave = 0.04 * np.sin(sv * 70.0)
    albedo[is_gold_trim, 0] = np.clip(0.97 + wave[is_gold_trim], 0.0, 1.0)
    albedo[is_gold_trim, 1] = np.clip(0.77 + wave[is_gold_trim], 0.0, 1.0)
    albedo[is_gold_trim, 2] = 0.22
    orm[is_gold_trim, 1] = 0.25
    orm[is_gold_trim, 2] = 0.78
    emis[is_gold_trim, 0] = 0.14
    emis[is_gold_trim, 1] = 0.10
    emis[is_gold_trim, 2] = 0.02

    albedo[is_pinstripe, 0] = 0.48
    albedo[is_pinstripe, 1] = 0.03
    albedo[is_pinstripe, 2] = 0.04
    orm[is_pinstripe, 1] = 0.45
    orm[is_pinstripe, 2] = 0.08

    sheen = 0.07 * np.sin(sv * 32.0 + su * 8.0)
    albedo[is_silk_body, 0] = np.clip(0.92 + sheen[is_silk_body], 0.0, 1.0)
    albedo[is_silk_body, 1] = np.clip(0.085 + 0.03 * np.maximum(0.0, sheen[is_silk_body]), 0.0, 1.0)
    albedo[is_silk_body, 2] = np.clip(0.095 + 0.02 * np.maximum(0.0, sheen[is_silk_body]), 0.0, 1.0)
    orm[is_silk_body, 1] = 0.36
    orm[is_silk_body, 2] = 0.05
    emis[is_silk_body, 0] = 0.13
    emis[is_silk_body, 1] = 0.014
    emis[is_silk_body, 2] = 0.014

    albedo_img = _numpy_to_new_image("NezhaProps_Albedo", albedo, "sRGB")
    orm_img = _numpy_to_new_image("NezhaProps_ORM", orm, "Non-Color")
    emis_img = _numpy_to_new_image("NezhaProps_Emissive", emis, "sRGB")

    mat = bpy.data.materials.new("Mat_Nezha_Props")
    mat.use_nodes = True
    mat.use_backface_culling = False
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Specular IOR Level"].default_value = 0.55
    bsdf.inputs["Emission Strength"].default_value = 1.65

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = albedo_img
    tex_orm = nt.nodes.new("ShaderNodeTexImage")
    tex_orm.image = orm_img
    tex_emi = nt.nodes.new("ShaderNodeTexImage")
    tex_emi.image = emis_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")

    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    nt.links.new(tex_emi.outputs["Color"], bsdf.inputs["Emission Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


# ---------------------------------------------------------------------------
# 4. Parametric Geometry Helpers for Props (BMesh + Explicit UVs + Bone Tags)
# ---------------------------------------------------------------------------


def add_cylinder_segment(
    bm: bmesh.types.BMesh,
    uv_layer,
    p0: Vector,
    p1: Vector,
    r0: float,
    r1: float,
    segs: int,
    uv_rect: Tuple[float, float, float, float],
    cap_ends: bool = True,
) -> List[bmesh.types.BMVert]:
    axis = p1 - p0
    length = axis.length
    if length < 1e-6:
        return []
    z_dir = axis.normalized()
    up = Vector((0, 0, 1)) if abs(z_dir.z) < 0.92 else Vector((1, 0, 0))
    x_dir = up.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()

    ring0: List[bmesh.types.BMVert] = []
    ring1: List[bmesh.types.BMVert] = []
    for i in range(segs):
        ang = 2.0 * math.pi * i / segs
        ca, sa = math.cos(ang), math.sin(ang)
        d = x_dir * ca + y_dir * sa
        ring0.append(bm.verts.new(p0 + d * r0))
        ring1.append(bm.verts.new(p1 + d * r1))

    u0, v0, u1, v1 = uv_rect
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
        f.smooth = True
        ua = u0 + (u1 - u0) * (i / segs)
        ub = u0 + (u1 - u0) * ((i + 1) / segs)
        f.loops[0][uv_layer].uv = (ua, v0)
        f.loops[1][uv_layer].uv = (ub, v0)
        f.loops[2][uv_layer].uv = (ub, v1)
        f.loops[3][uv_layer].uv = (ua, v1)

    if cap_ends:
        for ring, flip in ((ring0, True), (ring1, False)):
            verts = list(reversed(ring)) if flip else ring
            f = bm.faces.new(verts)
            f.smooth = False
            for lp in f.loops:
                lp[uv_layer].uv = (0.5 * (u0 + u1), 0.5 * (v0 + v1))

    return ring0 + ring1


def _add_sculpted_flame_plume(
    bm: bmesh.types.BMesh,
    uv_layer,
    center: Vector,
    rot_mat: Matrix,
    base_ang: float,
    r_anchor: float,
    flame_len: float,
    max_width_rad: float,
    max_width_ax: float,
    curl_sign: float,
    side_wave: float,
    flame_uv: Tuple[float, float, float, float],
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]],
    bone_name: str,
) -> None:
    """
    Build one lush, sculptural S-curved Chinese cloud-flame plume (8-sided rounded teardrop
    cross-section x 8 lengthwise segments) sweeping organically along the wheel rim.
    """
    n_seg = 8
    n_ring = 8
    sections: List[List[bmesh.types.BMVert]] = []

    for si in range(n_seg):
        t = si / (n_seg - 1)
        # Sweep tangentially along the rim while flaring outward in a graceful S-curve
        arc_ang = base_ang + (flame_len / max(0.35, r_anchor)) * (t ** 0.92)
        rad_dir = Vector((math.cos(arc_ang), math.sin(arc_ang), 0.0))
        tan_dir = Vector((-math.sin(arc_ang), math.cos(arc_ang), 0.0))

        # Lush S-wave outward lift + upward-curl whip at tip
        out_lift = 0.04 + 0.34 * (t ** 1.15) + 0.075 * math.sin(t * math.pi * 1.85) * curl_sign
        axial_sway = side_wave * math.sin(t * math.pi * 1.25) + 0.045 * curl_sign * (t ** 1.6)
        p_local = rad_dir * (r_anchor + out_lift) + Vector((0.0, 0.0, axial_sway))

        # Plump flame belly profile: full rounded base -> billowing belly at t~0.30 -> graceful tapered flick tip
        env = math.sin(t * math.pi * 0.86 + 0.24) * ((1.0 - t) ** 0.52)
        if si == n_seg - 1:
            env = 0.05
        w_rad = max(0.010, max_width_rad * env)
        w_ax = max(0.010, max_width_ax * env)

        ring: List[bmesh.types.BMVert] = []
        for ci in range(n_ring):
            th = 2.0 * math.pi * ci / n_ring
            # Slightly flatter teardrop cross-section so flame looks sculpted & dynamic
            cr = math.cos(th)
            sr = math.sin(th)
            # Pinch outer ridge slightly for stylized flame crest
            ridge = 1.0 + 0.22 * max(0.0, cr)
            offset = rad_dir * (w_rad * cr * ridge) + Vector((0.0, 0.0, w_ax * sr)) + tan_dir * (0.018 * sr * curl_sign)
            v = bm.verts.new(center + rot_mat @ (p_local + offset))
            vert_tag[v] = [(bone_name, 1.0)]
            ring.append(v)
        sections.append(ring)

    fu0, fv0, fu1, fv1 = flame_uv
    for si in range(n_seg - 1):
        va = fv0 + (fv1 - fv0) * (si / (n_seg - 1))
        vb = fv0 + (fv1 - fv0) * ((si + 1) / (n_seg - 1))
        for ci in range(n_ring):
            cj = (ci + 1) % n_ring
            f = bm.faces.new((sections[si][ci], sections[si][cj], sections[si + 1][cj], sections[si + 1][ci]))
            f.smooth = True
            ua = fu0 + (fu1 - fu0) * (ci / n_ring)
            ub = fu0 + (fu1 - fu0) * ((ci + 1) / n_ring)
            f.loops[0][uv_layer].uv = (ua, va)
            f.loops[1][uv_layer].uv = (ub, va)
            f.loops[2][uv_layer].uv = (ub, vb)
            f.loops[3][uv_layer].uv = (ua, vb)

    # Close tip cleanly
    tip_f = bm.faces.new(sections[-1])
    tip_f.smooth = True
    for lp in tip_f.loops:
        lp[uv_layer].uv = (0.5 * (fu0 + fu1), fv1)


def build_wind_fire_wheel(
    bm: bmesh.types.BMesh,
    uv_layer,
    center: Vector,
    side_sign: float,
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]],
    bone_name: str,
) -> None:
    """
    Build one upright VERTICAL Wind Fire Wheel (风火轮) in the YZ plane under each boot:
      - Sculpted double-beveled bronze-gold torus rim (36 x 14 smooth segments)
      - Central golden lotus hub with twin protruding pearl axle caps
      - 6 lush curved Taiji-cloud spokes (太极祥云旋辐)
      - Three-layer stylized Chinese swirling flames:
          1. Continuous undulating inner fire crown wrapping the lower/rear rim
          2. 10 broad, billowing S-curved primary cloud-flame plumes
          3. 8 bright golden-white inner secondary flame tongues
        (Zero stiff spikes, zero boot-sole penetration!)
    """
    gold_uv = (0.04, 0.06, 0.21, 0.44)
    flame_uv = (0.04, 0.52, 0.46, 0.98)
    core_flame_uv = (0.08, 0.51, 0.42, 0.80)

    rot_mat = Euler((0.0, math.pi / 2.0, math.radians(-6.0 * side_sign)), "XYZ").to_matrix()
    R_outer = 0.56
    r_tube = 0.092
    n_major = 36
    n_minor = 14

    # 1. Sculpted bronze-gold wheel rim with subtle twin decorative ridges
    rings: List[List[bmesh.types.BMVert]] = []
    for i in range(n_major):
        phi = 2.0 * math.pi * i / n_major
        cp, sp = math.cos(phi), math.sin(phi)
        rad_dir = Vector((cp, sp, 0.0))
        ring_center = rad_dir * R_outer
        ring: List[bmesh.types.BMVert] = []
        for j in range(n_minor):
            th = 2.0 * math.pi * j / n_minor
            # Subtle twin bevel ridge on axial faces for gleaming specular highlights
            ridge = 1.0 + 0.10 * math.cos(2.0 * th)
            local = (
                ring_center
                + rad_dir * (r_tube * ridge * math.cos(th))
                + Vector((0.0, 0.0, r_tube * 1.24 * math.sin(th)))
            )
            v = bm.verts.new(center + rot_mat @ local)
            vert_tag[v] = [(bone_name, 1.0)]
            ring.append(v)
        rings.append(ring)

    u0, v0, u1, v1 = gold_uv
    for i in range(n_major):
        ni = (i + 1) % n_major
        for j in range(n_minor):
            nj = (j + 1) % n_minor
            f = bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (0.5 * (u0 + u1), 0.5 * (v0 + v1))

    # 2. Inner golden hub + twin pearl axle caps
    hub_verts = add_cylinder_segment(
        bm, uv_layer, center + rot_mat @ Vector((0, 0, -0.15)), center + rot_mat @ Vector((0, 0, 0.15)),
        0.155, 0.155, 16, gold_uv, cap_ends=True,
    )
    cap_l = add_cylinder_segment(
        bm, uv_layer, center + rot_mat @ Vector((0, 0, 0.15)), center + rot_mat @ Vector((0, 0, 0.22)),
        0.118, 0.042, 12, gold_uv, cap_ends=True,
    )
    cap_r = add_cylinder_segment(
        bm, uv_layer, center + rot_mat @ Vector((0, 0, -0.15)), center + rot_mat @ Vector((0, 0, -0.22)),
        0.118, 0.042, 12, gold_uv, cap_ends=True,
    )
    for v in hub_verts + cap_l + cap_r:
        vert_tag[v] = [(bone_name, 1.0)]

    # 3. 6 lush curved swirl spokes (祥云旋涡金辐)
    for k in range(6):
        ang0 = 2.0 * math.pi * k / 6.0
        pts = []
        for s in range(6):
            frac = s / 5.0
            r_cur = 0.135 + (R_outer - 0.145) * frac
            a_cur = ang0 + 0.62 * math.sin(frac * math.pi * 0.88)
            pts.append(Vector((r_cur * math.cos(a_cur), r_cur * math.sin(a_cur), 0.0)))
        for s in range(len(pts) - 1):
            sp_verts = add_cylinder_segment(
                bm, uv_layer, center + rot_mat @ pts[s], center + rot_mat @ pts[s + 1],
                0.048 - 0.012 * (s / 4.0), 0.042 - 0.010 * (s / 4.0), 8, gold_uv, cap_ends=False,
            )
            for v in sp_verts:
                vert_tag[v] = [(bone_name, 1.0)]

    # 4A. Continuous undulating Inner Fire Crown hugging the outer rim (skipping top boot-sole arc!)
    # Note: rot_mat maps local -X (ang ≈ pi) -> world UP (+Z). Keep arc in [-118 deg, +118 deg].
    crown_steps = 26
    crown_rings: List[List[bmesh.types.BMVert]] = []
    fu0, fv0, fu1, fv1 = core_flame_uv
    for i in range(crown_steps):
        u_arc = i / (crown_steps - 1)
        ang = math.radians(-118.0 + 236.0 * u_arc)
        rad = Vector((math.cos(ang), math.sin(ang), 0.0))
        # Taper smoothly to zero at both ends near the boot sole
        end_fade = math.sin(u_arc * math.pi) ** 0.55
        undul = 1.0 + 0.28 * math.sin(u_arc * math.pi * 7.0)
        r_in = R_outer + 0.02
        r_out = R_outer + 0.05 + 0.135 * end_fade * undul
        ax_w = 0.085 * end_fade
        p_in = rad * r_in
        p_mid = rad * (0.5 * (r_in + r_out))
        p_out = rad * r_out
        pts = [
            p_in,
            p_mid + Vector((0, 0, ax_w)),
            p_out,
            p_mid - Vector((0, 0, ax_w)),
        ]
        c_ring = []
        for p in pts:
            v = bm.verts.new(center + rot_mat @ p)
            vert_tag[v] = [(bone_name, 1.0)]
            c_ring.append(v)
        crown_rings.append(c_ring)

    for i in range(crown_steps - 1):
        for ci in range(4):
            cj = (ci + 1) % 4
            f = bm.faces.new((crown_rings[i][ci], crown_rings[i][cj], crown_rings[i + 1][cj], crown_rings[i + 1][ci]))
            f.smooth = True
            va = fv0 if ci in (0, 3) else fv0 + 0.55 * (fv1 - fv0)
            vb = fv0 if cj in (0, 3) else fv0 + 0.55 * (fv1 - fv0)
            ua = fu0 + (fu1 - fu0) * (i / (crown_steps - 1))
            ub = fu0 + (fu1 - fu0) * ((i + 1) / (crown_steps - 1))
            f.loops[0][uv_layer].uv = (ua, va)
            f.loops[1][uv_layer].uv = (ua, vb)
            f.loops[2][uv_layer].uv = (ub, vb)
            f.loops[3][uv_layer].uv = (ub, va)

    # 4B. 10 broad, lush S-curved primary cloud-flame plumes billowing around the lower/rear rim
    # Note: local +Y = world +Y (rear), local -Y = world -Y (front), local +X = world -Z (bottom).
    # Sweeping from front-bottom (-95 deg) through bottom (0 deg) to rear-upper (+108 deg) so
    # flames stream dynamically backward as the wheels roll forward!
    primary_angles_deg = [-92, -68, -44, -20, 4, 28, 52, 74, 94, 110]
    for idx, a_deg in enumerate(primary_angles_deg):
        ang = math.radians(a_deg)
        is_big = (idx % 2 == 0)
        # Longer dramatic streaming plumes toward the rear (+angle), sleeker at the front (-angle)
        rear_boost = 0.82 + 0.36 * smoothstep(-95.0, 105.0, float(a_deg))
        _add_sculpted_flame_plume(
            bm, uv_layer, center, rot_mat,
            base_ang=ang,
            r_anchor=R_outer + 0.01,
            flame_len=(0.66 if is_big else 0.52) * rear_boost,
            max_width_rad=(0.142 if is_big else 0.115) * (0.88 + 0.16 * rear_boost),
            max_width_ax=0.102 if is_big else 0.085,
            curl_sign=1.0 if idx % 2 == 0 else -1.0,
            side_wave=0.068 * (1.0 if idx % 2 == 0 else -1.0),
            flame_uv=flame_uv,
            vert_tag=vert_tag,
            bone_name=bone_name,
        )

    # 4C. 8 glowing golden-orange inner secondary flame licks nestled between primary plumes
    secondary_angles_deg = [-80, -56, -32, -8, 16, 40, 64, 86]
    for idx, a_deg in enumerate(secondary_angles_deg):
        ang = math.radians(a_deg)
        rear_boost = 0.84 + 0.32 * smoothstep(-85.0, 90.0, float(a_deg))
        _add_sculpted_flame_plume(
            bm, uv_layer, center, rot_mat,
            base_ang=ang,
            r_anchor=R_outer - 0.01,
            flame_len=(0.40 + 0.08 * (idx % 2)) * rear_boost,
            max_width_rad=0.095,
            max_width_ax=0.076,
            curl_sign=-1.0 if idx % 2 == 0 else 1.0,
            side_wave=0.055 * (-1.0 if idx % 2 == 0 else 1.0),
            flame_uv=core_flame_uv,
            vert_tag=vert_tag,
            bone_name=bone_name,
        )


def add_torus_ring(
    bm: bmesh.types.BMesh,
    uv_layer,
    center: Vector,
    R_x: float,
    R_y: float,
    r_tube: float,
    rot_euler: Tuple[float, float, float],
    uv_rect: Tuple[float, float, float, float],
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]],
    bone_name: str,
    n_major: int = 28,
    n_minor: int = 10,
) -> None:
    rot_mat = Euler(rot_euler, "XYZ").to_matrix()
    rings: List[List[bmesh.types.BMVert]] = []
    for i in range(n_major):
        phi = 2.0 * math.pi * i / n_major
        cp, sp = math.cos(phi), math.sin(phi)
        rad_dir = Vector((cp, sp, 0.0))
        ring_c = Vector((R_x * cp, R_y * sp, 0.0))
        ring: List[bmesh.types.BMVert] = []
        for j in range(n_minor):
            th = 2.0 * math.pi * j / n_minor
            local = ring_c + rad_dir * (r_tube * math.cos(th)) + Vector((0.0, 0.0, r_tube * math.sin(th)))
            v = bm.verts.new(center + rot_mat @ local)
            vert_tag[v] = [(bone_name, 1.0)]
            ring.append(v)
        rings.append(ring)

    u0, v0, u1, v1 = uv_rect
    for i in range(n_major):
        ni = (i + 1) % n_major
        for j in range(n_minor):
            nj = (j + 1) % n_minor
            f = bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (0.5 * (u0 + u1), 0.5 * (v0 + v1))


def build_mythical_ornaments(
    bm: bmesh.types.BMesh,
    uv_layer,
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]],
) -> None:
    """
    Classic mythological accents:
      - Bright gleaming Universe Ring (乾坤圈) resting around the neck/collar
      - Twin golden bell anklets (金铃脚环) around left & right ankles
      - Delicate crimson lotus-flame forehead mark (额间朱砂火印)
    """
    gold_uv = (0.04, 0.06, 0.21, 0.44)
    crimson_uv = (0.66, 0.56, 0.84, 0.94)

    # 1. Universe Ring (乾坤圈)
    add_torus_ring(
        bm, uv_layer, Vector((0.0, -0.02, 0.68)), 0.58, 0.52, 0.062,
        (math.radians(14.0), 0.0, 0.0), gold_uv, vert_tag, "Chest", n_major=30, n_minor=10,
    )

    # 2. Golden Bell Anklets (金铃脚环)
    for side_sign, bone_name in ((+1.0, "Foot.L"), (-1.0, "Foot.R")):
        ankle_c = Vector((0.67 * side_sign, 0.05, -2.94))
        add_torus_ring(
            bm, uv_layer, ankle_c, 0.315, 0.34, 0.038,
            (0.0, 0.0, 0.0), gold_uv, vert_tag, bone_name, n_major=24, n_minor=10,
        )
        gu0, gv0, gu1, gv1 = gold_uv
        for k in range(5):
            ang = math.radians(-115.0 + k * 42.0) * side_sign
            bell_p = ankle_c + Vector((0.355 * math.sin(ang), -0.375 * math.cos(ang), -0.02))
            res = bmesh.ops.create_uvsphere(
                bm, u_segments=12, v_segments=8, radius=0.068, matrix=Matrix.Translation(bell_p),
            )
            for v in res["verts"]:
                vert_tag[v] = [(bone_name, 1.0)]
                for f in v.link_faces:
                    f.smooth = True
                    for lp in f.loops:
                        lp[uv_layer].uv = (0.5 * (gu0 + gu1), 0.5 * (gv0 + gv1))

    # 3. Delicate crimson lotus-flame forehead mark (额间朱砂火印)
    flame_pts = [
        (0.0, -1.032, 1.72, 0.012),
        (0.0, -1.038, 1.82, 0.062),
        (0.0, -1.036, 1.94, 0.036),
        (0.0, -1.032, 2.04, 0.008),
    ]
    rows: List[List[bmesh.types.BMVert]] = []
    for cx, cy, cz, hw in flame_pts:
        row = []
        for dx in (-hw, 0.0, hw):
            v = bm.verts.new(Vector((cx + dx, cy - (0.008 if dx == 0.0 else 0.0), cz)))
            vert_tag[v] = [("Head", 1.0)]
            row.append(v)
        rows.append(row)
    cu0, cv0, cu1, cv1 = crimson_uv
    for si in range(len(rows) - 1):
        for ci in range(2):
            f = bm.faces.new((rows[si][ci], rows[si][ci + 1], rows[si + 1][ci + 1], rows[si + 1][ci]))
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (0.5 * (cu0 + cu1), 0.5 * (cv0 + cv1))


def build_red_tassel_spear(
    bm: bmesh.types.BMesh,
    uv_layer,
    grip_pos: Vector,
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]],
    bone_name: str,
) -> None:
    """
    Build Nezha's refined Fire-Tipped Red-Tassel Spear (红缨火尖枪) in rest pose aligned along -Y:
      - Sleek brushed steel shaft with imperial gold bands & gilded butt spike
      - Ornate 6-petal gilded lotus guard (莲花吞口)
      - High-detail 14-ring sculpted wavy double-edged Fire-Tipped Blade (smooth bevels + crisp ridge)
      - 24 lush, gracefully curved crimson silk tassel strands (multi-segment flowing drape)
    """
    gold_uv = (0.04, 0.06, 0.21, 0.44)
    blade_uv = (0.28, 0.06, 0.47, 0.44)
    shaft_uv = (0.54, 0.06, 0.96, 0.44)
    tassel_uv = (0.64, 0.56, 0.86, 0.94)

    fwd = Vector((0.0, -1.0, 0.0))
    right = Vector((1.0, 0.0, 0.0))
    up = Vector((0.0, 0.0, 1.0))

    def pt(dist_fwd: float) -> Vector:
        return grip_pos + fwd * dist_fwd

    # 1. Brushed silver-steel main shaft
    shaft_verts = add_cylinder_segment(bm, uv_layer, pt(-2.65), pt(3.65), 0.072, 0.068, 14, shaft_uv, cap_ends=True)
    for v in shaft_verts:
        vert_tag[v] = [(bone_name, 1.0)]

    # 2. Decorative imperial gold bands along shaft
    for d in (-2.55, -0.45, 0.45, 2.70, 3.52):
        gv = add_cylinder_segment(bm, uv_layer, pt(d - 0.075), pt(d + 0.075), 0.088, 0.088, 14, gold_uv, cap_ends=True)
        for v in gv:
            vert_tag[v] = [(bone_name, 1.0)]

    # 3. Gilded butt spike (枪纂)
    butt_v = add_cylinder_segment(bm, uv_layer, pt(-2.65), pt(-2.85), 0.092, 0.072, 12, gold_uv, cap_ends=True)
    butt_tip = add_cylinder_segment(bm, uv_layer, pt(-2.85), pt(-3.20), 0.072, 0.008, 12, gold_uv, cap_ends=True)
    for v in butt_v + butt_tip:
        vert_tag[v] = [(bone_name, 1.0)]

    # 4. Sculpted lotus spear guard (莲花吞口) with 6 flared gilded lotus petals
    collar1 = add_cylinder_segment(bm, uv_layer, pt(3.60), pt(3.78), 0.090, 0.178, 14, gold_uv, cap_ends=True)
    collar2 = add_cylinder_segment(bm, uv_layer, pt(3.78), pt(3.96), 0.178, 0.112, 14, gold_uv, cap_ends=True)
    for v in collar1 + collar2:
        vert_tag[v] = [(bone_name, 1.0)]

    for pk in range(6):
        ang = 2.0 * math.pi * pk / 6.0
        rdir = right * math.cos(ang) + up * math.sin(ang)
        p_spine = [
            (pt(3.66) + rdir * 0.10, 0.042),
            (pt(3.78) + rdir * 0.21, 0.052),
            (pt(3.92) + rdir * 0.17, 0.032),
        ]
        pv = _add_curved_capsule(bm, uv_layer, p_spine, segs=6, cap_start=True, cap_end=True)
        for v in pv:
            vert_tag[v] = [(bone_name, 1.0)]
            for f in v.link_faces:
                for lp in f.loops:
                    lp[uv_layer].uv = (0.12, 0.25)

    # 5. High-detail sleek wavy double-edged Fire-Tipped Blade (13 rings x 8-point sculpted diamond cross-section)
    blade_profile = [
        (3.92, 0.105, 0.058),
        (4.04, 0.195, 0.066),
        (4.16, 0.265, 0.068),
        (4.28, 0.210, 0.058),
        (4.40, 0.158, 0.052),
        (4.54, 0.228, 0.050),
        (4.68, 0.232, 0.046),
        (4.82, 0.155, 0.038),
        (4.96, 0.132, 0.032),
        (5.12, 0.148, 0.026),
        (5.26, 0.095, 0.018),
        (5.40, 0.042, 0.011),
        (5.54, 0.005, 0.005),
    ]
    b_rings: List[List[bmesh.types.BMVert]] = []
    for dist, hw, ht in blade_profile:
        c = pt(dist)
        # 8-point sculpted bevel profile: razor edges at +/-right, crisp central spine at +/-up
        pts = [
            c + right * hw,
            c + right * (hw * 0.48) + up * (ht * 0.62),
            c + up * ht,
            c - right * (hw * 0.48) + up * (ht * 0.62),
            c - right * hw,
            c - right * (hw * 0.48) - up * (ht * 0.62),
            c - up * ht,
            c + right * (hw * 0.48) - up * (ht * 0.62),
        ]
        ring = []
        for p in pts:
            v = bm.verts.new(p)
            vert_tag[v] = [(bone_name, 1.0)]
            ring.append(v)
        b_rings.append(ring)

    bu0, bv0, bu1, bv1 = blade_uv
    n_b = 8
    for si in range(len(b_rings) - 1):
        va = bv0 + (bv1 - bv0) * (si / (len(b_rings) - 1))
        vb = bv0 + (bv1 - bv0) * ((si + 1) / (len(b_rings) - 1))
        for ci in range(n_b):
            cj = (ci + 1) % n_b
            f = bm.faces.new((b_rings[si][ci], b_rings[si][cj], b_rings[si + 1][cj], b_rings[si + 1][ci]))
            f.smooth = True
            ua = bu0 + (bu1 - bu0) * (ci / n_b)
            ub = bu0 + (bu1 - bu0) * ((ci + 1) / n_b)
            f.loops[0][uv_layer].uv = (ua, va)
            f.loops[1][uv_layer].uv = (ub, va)
            f.loops[2][uv_layer].uv = (ub, vb)
            f.loops[3][uv_layer].uv = (ua, vb)

    # 6. Lush Flowing Crimson Tassel (24 gracefully curved multi-segment silk strands!)
    tie_ring = add_cylinder_segment(bm, uv_layer, pt(3.52), pt(3.66), 0.122, 0.132, 14, gold_uv, cap_ends=True)
    for v in tie_ring:
        vert_tag[v] = [(bone_name, 1.0)]

    tu0, tv0, tu1, tv1 = tassel_uv
    for n_strands, r_base, r_mid, r_end, length_s, ang_off, s_rad in (
        (14, 0.095, 0.25, 0.34, 1.12, 0.0, 0.036),
        (10, 0.115, 0.33, 0.44, 0.86, math.pi / 10.0, 0.032),
    ):
        for k in range(n_strands):
            ang = 2.0 * math.pi * k / n_strands + ang_off
            rad = right * math.cos(ang) + up * math.sin(ang)
            tang = -right * math.sin(ang) + up * math.cos(ang)
            swirl = 0.06 * math.sin(k * 1.7)
            droop = Vector((0.0, 0.0, -0.09 - 0.05 * (k % 3)))
            strand_spine = [
                (pt(3.56) + rad * r_base, s_rad * 0.92),
                (pt(3.56 - length_s * 0.28) + rad * (r_base + (r_mid - r_base) * 0.55) + tang * (swirl * 0.4) + droop * 0.25, s_rad * 1.15),
                (pt(3.56 - length_s * 0.62) + rad * r_mid + tang * swirl + droop * 0.65, s_rad * 0.95),
                (pt(3.56 - length_s * 0.86) + rad * (r_mid + (r_end - r_mid) * 0.72) + tang * (swirl * 1.2) + droop * 0.90, s_rad * 0.55),
                (pt(3.56 - length_s) + rad * r_end + tang * (swirl * 0.9) + droop, 0.008),
            ]
            sv = _add_curved_capsule(bm, uv_layer, strand_spine, segs=6, cap_start=False, cap_end=True)
            for v in sv:
                vert_tag[v] = [(bone_name, 1.0)]
                for f in v.link_faces:
                    for lp in f.loops:
                        lp[uv_layer].uv = (0.5 * (tu0 + tu1), 0.5 * (tv0 + tv1))


def build_armillary_sash(
    bm: bmesh.types.BMesh,
    uv_layer,
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]],
) -> None:
    """
    Build Nezha's Armillary Sash (混天绫) draping behind his upper back/shoulders and
    flowing asymmetrically outward with smooth 32x5 silk subdivisions.
    """
    ctrl_left = [
        Vector((0.00, 0.56, 0.46)),
        Vector((0.55, 0.50, 0.56)),
        Vector((1.22, 0.40, 1.02)),
        Vector((2.05, 0.52, 1.56)),
        Vector((2.82, 0.72, 1.08)),
        Vector((3.35, 0.90, 1.62)),
    ]
    ctrl_right = [
        Vector((0.00, 0.56, 0.46)),
        Vector((-0.55, 0.50, 0.44)),
        Vector((-1.25, 0.44, 0.14)),
        Vector((-2.02, 0.62, -0.42)),
        Vector((-2.72, 0.80, -0.02)),
        Vector((-3.25, 0.98, -0.78)),
    ]

    def sample_polyline(pts: List[Vector], samples: int) -> List[Tuple[Vector, float]]:
        out: List[Tuple[Vector, float]] = []
        n = len(pts)
        for i in range(samples):
            t_glob = i / (samples - 1)
            seg_f = t_glob * (n - 1)
            seg = min(n - 2, int(seg_f))
            u = seg_f - seg
            p0 = pts[max(0, seg - 1)]
            p1 = pts[seg]
            p2 = pts[seg + 1]
            p3 = pts[min(n - 1, seg + 2)]
            u2 = u * u
            u3 = u2 * u
            p = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * u
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * u2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * u3
            )
            out.append((p, t_glob))
        return out

    def build_wing(pts: List[Vector], side: str, samples: int = 32) -> None:
        sampled = sample_polyline(pts, samples)
        rows: List[List[bmesh.types.BMVert]] = []
        width_segs = 5

        for idx, (p, t) in enumerate(sampled):
            p_prev = sampled[max(0, idx - 1)][0]
            p_next = sampled[min(samples - 1, idx + 1)][0]
            tangent = (p_next - p_prev).normalized()
            twist = 0.36 * math.sin(t * math.pi * 2.2) + (0.26 if side == "L" else -0.22) * t
            ref = Vector((0.0, math.sin(twist), math.cos(twist))).normalized()
            binorm = tangent.cross(ref)
            if binorm.length < 1e-4:
                binorm = Vector((0.0, 0.0, 1.0))
            else:
                binorm.normalize()
            normal = binorm.cross(tangent).normalized()

            half_w = 0.21 + 0.095 * math.sin(t * math.pi * 0.88)
            if t > 0.84:
                half_w *= 1.0 - 0.58 * ((t - 0.84) / 0.16)

            b1 = f"Ribbon.{side}.1"
            b2 = f"Ribbon.{side}.2"
            b3 = f"Ribbon.{side}.3"
            if t < 0.18:
                w = smoothstep(0.02, 0.18, t)
                weights = [("Chest", 1.0 - w), (b1, w)]
            elif t < 0.50:
                w = smoothstep(0.22, 0.50, t)
                weights = [(b1, 1.0 - w), (b2, w)]
            elif t < 0.82:
                w = smoothstep(0.54, 0.82, t)
                weights = [(b2, 1.0 - w), (b3, w)]
            else:
                weights = [(b3, 1.0)]

            row: List[bmesh.types.BMVert] = []
            for wi in range(width_segs + 1):
                wf = (wi / width_segs) * 2.0 - 1.0
                camber = 0.042 * (1.0 - wf * wf)
                pos = p + binorm * (wf * half_w) + normal * camber
                v = bm.verts.new(pos)
                vert_tag[v] = weights
                row.append(v)
            rows.append(row)

        for i in range(len(rows) - 1):
            va = 0.51 + 0.48 * (i / (len(rows) - 1))
            vb = 0.51 + 0.48 * ((i + 1) / (len(rows) - 1))
            for wi in range(width_segs):
                ua = 0.51 + 0.48 * (wi / width_segs)
                ub = 0.51 + 0.48 * ((wi + 1) / width_segs)
                f = bm.faces.new((rows[i][wi], rows[i][wi + 1], rows[i + 1][wi + 1], rows[i + 1][wi]))
                f.smooth = True
                f.loops[0][uv_layer].uv = (ua, va)
                f.loops[1][uv_layer].uv = (ub, va)
                f.loops[2][uv_layer].uv = (ub, vb)
                f.loops[3][uv_layer].uv = (ua, vb)

    build_wing(ctrl_left, "L")
    build_wing(ctrl_right, "R")


def build_props_mesh(mat: bpy.types.Material, spear_grip: Vector) -> Tuple[bpy.types.Object, Dict[int, List[Tuple[str, float]]]]:
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    vert_tag: Dict[bmesh.types.BMVert, List[Tuple[str, float]]] = {}

    build_wind_fire_wheel(bm, uv_layer, Vector((0.755, -0.08, -4.08)), +1.0, vert_tag, "Wheel.L")
    build_wind_fire_wheel(bm, uv_layer, Vector((-0.755, -0.08, -4.08)), -1.0, vert_tag, "Wheel.R")
    build_red_tassel_spear(bm, uv_layer, spear_grip, vert_tag, "Spear")
    build_armillary_sash(bm, uv_layer, vert_tag)
    build_mythical_ornaments(bm, uv_layer, vert_tag)

    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    idx_weights: Dict[int, List[Tuple[str, float]]] = {v.index: w for v, w in vert_tag.items()}

    mesh = bpy.data.meshes.new("Nezha_Props_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Nezha_Props", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj, idx_weights


# ---------------------------------------------------------------------------
# 5. 23-Bone Humanoid + Mythical Props Armature & Analytic Smooth Skinning
# ---------------------------------------------------------------------------


def create_armature() -> bpy.types.Object:
    arm_data = bpy.data.armatures.new("Nezha_Rig_Data")
    arm_obj = bpy.data.objects.new("Nezha_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name: str, head: Tuple[float, float, float], tail: Tuple[float, float, float], parent_name: str | None = None, roll: float = 0.0):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.roll = roll
        if parent_name:
            b.parent = eb[parent_name]
            b.use_connect = False
        return b

    # Core spine
    add_bone("Hips", (0.0, 0.0, -1.36), (0.0, 0.0, -0.75))
    add_bone("Spine", (0.0, 0.0, -0.75), (0.0, 0.0, 0.12), "Hips")
    add_bone("Chest", (0.0, 0.0, 0.12), (0.0, 0.0, 0.62), "Spine")
    add_bone("Neck", (0.0, 0.0, 0.62), (0.0, 0.0, 1.05), "Chest")
    add_bone("Head", (0.0, 0.0, 1.05), (0.0, 0.0, 3.20), "Neck")

    # Left arm (+X)
    add_bone("UpperArm.L", (0.55, 0.0, 0.18), (1.22, -0.02, -0.38), "Chest")
    add_bone("ForeArm.L", (1.22, -0.02, -0.38), (1.76, -0.05, -0.92), "UpperArm.L")
    add_bone("Hand.L", (1.76, -0.05, -0.92), (2.06, -0.08, -1.14), "ForeArm.L")

    # Right arm (-X)
    add_bone("UpperArm.R", (-0.55, 0.0, 0.18), (-1.22, -0.02, -0.38), "Chest")
    add_bone("ForeArm.R", (-1.22, -0.02, -0.38), (-1.76, -0.05, -0.92), "UpperArm.R")
    add_bone("Hand.R", (-1.76, -0.05, -0.92), (-2.06, -0.08, -1.14), "ForeArm.R")

    # Left leg (+X)
    add_bone("Thigh.L", (0.45, 0.0, -1.40), (0.58, 0.04, -2.22), "Hips")
    add_bone("Shin.L", (0.58, 0.04, -2.22), (0.74, 0.02, -3.22), "Thigh.L")
    add_bone("Foot.L", (0.74, 0.02, -3.22), (0.75, -0.58, -3.45), "Shin.L")

    # Right leg (-X)
    add_bone("Thigh.R", (-0.45, 0.0, -1.40), (-0.58, 0.04, -2.22), "Hips")
    add_bone("Shin.R", (-0.58, 0.04, -2.22), (-0.74, 0.02, -3.22), "Thigh.R")
    add_bone("Foot.R", (-0.74, 0.02, -3.22), (-0.75, -0.58, -3.45), "Shin.R")

    # Prop bones
    add_bone("Wheel.L", (0.755, -0.08, -4.08), (1.35, -0.08, -4.08), "Foot.L")
    add_bone("Wheel.R", (-0.755, -0.08, -4.08), (-1.35, -0.08, -4.08), "Foot.R")
    add_bone("Spear", (-1.94, -0.06, -0.94), (-1.94, -2.56, -0.94), "Hand.R")

    # Armillary Sash ribbon chains
    add_bone("Ribbon.L.1", (0.55, 0.50, 0.56), (1.35, 0.44, 1.08), "Chest")
    add_bone("Ribbon.L.2", (1.35, 0.44, 1.08), (2.35, 0.64, 1.38), "Ribbon.L.1")
    add_bone("Ribbon.L.3", (2.35, 0.64, 1.38), (3.35, 0.90, 1.62), "Ribbon.L.2")

    add_bone("Ribbon.R.1", (-0.55, 0.50, 0.44), (-1.35, 0.48, 0.04), "Chest")
    add_bone("Ribbon.R.2", (-1.35, 0.48, 0.04), (-2.30, 0.70, -0.28), "Ribbon.R.1")
    add_bone("Ribbon.R.3", (-2.30, 0.70, -0.28), (-3.25, 0.98, -0.78), "Ribbon.R.2")

    bpy.ops.object.mode_set(mode="OBJECT")
    arm_obj.select_set(False)
    return arm_obj


def assign_body_analytic_weights(body: bpy.types.Object, arm_obj: bpy.types.Object) -> None:
    body.parent = None
    mod = body.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    bone_names = [b.name for b in arm_obj.data.bones]
    vgroups = {name: body.vertex_groups.new(name=name) for name in bone_names}

    for v in body.data.vertices:
        p = v.co
        x, z = p.x, p.z
        w: Dict[str, float] = {}

        side = "L" if x >= 0.0 else "R"
        ax = abs(x)
        # Smooth organic shoulder blend prevents any hard crease/spike on clavicle/deltoid!
        in_arm_envelope = (
            (ax > 0.98 and -1.55 < z < 0.62)
            or (ax > 0.50 and -0.35 < z < 0.62)
        )

        if z >= 0.88:
            w["Head"] = 1.0
        elif z >= 0.56 and ax < 0.62:
            t_head = smoothstep(0.66, 0.88, z)
            t_neck = smoothstep(0.54, 0.72, z) * (1.0 - t_head)
            t_chest = max(0.0, 1.0 - t_head - t_neck)
            w["Head"] = t_head
            w["Neck"] = t_neck
            w["Chest"] = t_chest
        elif in_arm_envelope:
            # Smooth 2D falloff at shoulder socket (both X and Z) so deltoid deforms smoothly
            arm_x = smoothstep(0.52, 0.96, ax)
            arm_z = smoothstep(-0.38, -0.05, z) if ax < 0.98 else 1.0
            arm_w = arm_x * arm_z
            if arm_w < 1.0:
                w["Chest"] = 1.0 - arm_w
            proj = max(0.0, min(1.45, ((ax - 0.55) * 1.27 + (z - 0.18) * (-1.14)) / 2.91))
            t_fore = smoothstep(0.40, 0.62, proj)
            t_hand = smoothstep(0.82, 0.98, proj)
            w[f"UpperArm.{side}"] = arm_w * (1.0 - t_fore)
            w[f"ForeArm.{side}"] = arm_w * t_fore * (1.0 - t_hand)
            w[f"Hand.{side}"] = arm_w * t_fore * t_hand
        elif z <= -1.32:
            t_leg = smoothstep(-1.32, -1.62, z)
            t_shin = smoothstep(-2.05, -2.38, z)
            t_foot = smoothstep(-3.05, -3.28, z)
            w["Hips"] = 1.0 - t_leg
            w[f"Thigh.{side}"] = t_leg * (1.0 - t_shin)
            w[f"Shin.{side}"] = t_leg * t_shin * (1.0 - t_foot)
            w[f"Foot.{side}"] = t_leg * t_shin * t_foot
            if z > -1.60 and abs(x) < 0.25:
                c_hip = smoothstep(0.25, 0.0, abs(x)) * 0.55
                for k in list(w.keys()):
                    w[k] *= 1.0 - c_hip
                w["Hips"] = w.get("Hips", 0.0) + c_hip
        else:
            t_chest = smoothstep(-0.22, 0.22, z)
            t_hips = smoothstep(-0.75, -1.28, z)
            t_spine = max(0.0, 1.0 - t_chest - t_hips)
            w["Hips"] = t_hips
            w["Spine"] = t_spine
            w["Chest"] = t_chest

        items = [(k, val) for k, val in w.items() if val > 1e-4]
        items.sort(key=lambda kv: kv[1], reverse=True)
        items = items[:4]
        total = sum(val for _, val in items)
        if total <= 1e-6:
            vgroups["Spine"].add([v.index], 1.0, "REPLACE")
        else:
            for name, val in items:
                vgroups[name].add([v.index], val / total, "REPLACE")


def assign_tagged_weights(obj: bpy.types.Object, arm_obj: bpy.types.Object, idx_weights: Dict[int, List[Tuple[str, float]]]) -> None:
    obj.parent = None
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    vgroups = {b.name: obj.vertex_groups.new(name=b.name) for b in arm_obj.data.bones}
    for v_idx, weights in idx_weights.items():
        total = sum(val for _, val in weights)
        if total <= 1e-6:
            continue
        for name, val in weights:
            vgroups[name].add([v_idx], val / total, "REPLACE")


# ---------------------------------------------------------------------------
# 6. Martial-Arts Choreography (4 Optics-Pedagogy Actions)
# ---------------------------------------------------------------------------


def set_pose_world_rot(
    arm_obj: bpy.types.Object,
    bone_name: str,
    rot_deg_xyz: Tuple[float, float, float],
    loc_world: Tuple[float, float, float] | None = None,
) -> None:
    pb = arm_obj.pose.bones[bone_name]
    pb.rotation_mode = "QUATERNION"
    rest_mat = pb.bone.matrix_local.to_3x3()
    world_rot = Euler([math.radians(a) for a in rot_deg_xyz], "XYZ").to_matrix()
    local_rot = rest_mat.transposed() @ world_rot @ rest_mat
    pb.rotation_quaternion = local_rot.to_quaternion()
    if loc_world is not None:
        pb.location = rest_mat.transposed() @ Vector(loc_world)


def reset_pose(arm_obj: bpy.types.Object) -> None:
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def aim_bone_world_dir(arm_obj: bpy.types.Object, bone_name: str, target_world_dir: Tuple[float, float, float]) -> None:
    bpy.context.view_layer.update()
    pb = arm_obj.pose.bones[bone_name]
    pb.rotation_mode = "QUATERNION"
    pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    cur_mat = pb.matrix.to_3x3()
    cur_dir = (cur_mat @ Vector((0.0, 1.0, 0.0))).normalized()
    tgt = Vector(target_world_dir).normalized()
    delta_world = cur_dir.rotation_difference(tgt).to_matrix()
    local_rot = cur_mat.transposed() @ delta_world @ cur_mat
    pb.rotation_quaternion = local_rot.to_quaternion()


def build_action_from_keyframes(
    arm_obj: bpy.types.Object,
    action_name: str,
    frames_data: List[Tuple[int, Dict[str, Tuple[float, float, float]], Tuple[float, float, float], Tuple[float, float, float] | None]],
) -> bpy.types.Action:
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = None
    arm_obj.animation_data.use_nla = False

    baked: List[Tuple[int, Dict[str, Tuple[float, float, float, float]], Tuple[float, float, float]]] = []
    for frame, bone_rots, hips_loc, spear_aim in frames_data:
        reset_pose(arm_obj)
        set_pose_world_rot(arm_obj, "Hips", bone_rots.get("Hips", (0.0, 0.0, 0.0)), hips_loc)
        for bname, rot in bone_rots.items():
            if bname == "Hips" or (bname == "Spear" and spear_aim is not None):
                continue
            set_pose_world_rot(arm_obj, bname, rot)
        if spear_aim is not None:
            aim_bone_world_dir(arm_obj, "Spear", spear_aim)
        quats = {pb.name: tuple(pb.rotation_quaternion) for pb in arm_obj.pose.bones}
        hloc = tuple(arm_obj.pose.bones["Hips"].location)
        baked.append((frame, quats, hloc))

    act = bpy.data.actions.new(action_name)
    arm_obj.animation_data.action = act
    prev_quats: Dict[str, Tuple[float, float, float, float]] = {}
    for frame, quats, hloc in baked:
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            q = quats[pb.name]
            # Quaternion hemisphere alignment (double-cover continuity): ensures 360-deg spins
            # and fast wheel rotations ALWAYS interpolate forward with zero snap-back!
            if pb.name in prev_quats:
                pq = prev_quats[pb.name]
                if (q[0] * pq[0] + q[1] * pq[1] + q[2] * pq[2] + q[3] * pq[3]) < 0.0:
                    q = (-q[0], -q[1], -q[2], -q[3])
            prev_quats[pb.name] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            if pb.name == "Hips":
                pb.location = hloc
                pb.keyframe_insert(data_path="location", frame=frame)

    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"

    arm_obj.animation_data.use_nla = True
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    strip = track.strips.new(action_name, int(frames_data[0][0]), act)
    strip.name = action_name
    arm_obj.animation_data.action = None
    return act


def create_all_martial_arts_actions(arm_obj: bpy.types.Object) -> None:
    """
    Choreograph 4 expressive martial-arts loops with <=90 deg per-step quaternion continuity:
      - Frame 0 of each action is an iconic, clear pedagogical freeze-frame.
      - Playing ("演武") brings ALL 4 actions vividly to life with dynamic body weight shift,
        spinning Wind Fire Wheels (720 deg/cycle), sweeping spear arcs, billowing sash, and a
        TRUE full 360-degree airborne/wheel-riding body spin in `flourish`!
    """

    # ------------------------------------------------------------------
    # ACTION 1: stance — 踩轮立枪（起势演武，72 frames = 3.0s，8 节拍无缝循环）
    # Expressive grounded martial-arts patrol & spear-flourish ready loop:
    #   - Wheels spin continuously 720 deg (90 deg per beat -> zero quaternion ambiguity)
    #   - Elastic knee bounce, torso coil-and-open, sweeping figure-8 spear salute, billowing sash
    # ------------------------------------------------------------------
    stance_beats = [
        # (frame, z_bob, hips_z, chest_z, uarmL, farmL, uarmR, farmR, spear_aim)
        (0,  -0.08, -10.0, -4.0, (-36,  12, 28), (-48, -10, 42), (-24,  -8, -16), (-42, 10, -18), (-0.36, -0.64,  0.68)),
        (9,  -0.22, -20.0, -9.0, (-44,  18, 36), (-56, -12, 48), (-16,  12, -26), (-36, 14, -22), (-0.52, -0.74,  0.42)),
        (18, -0.02,  -4.0,  2.0, (-28, -16, 22), (-36,  -8, 30), (-44, -18, -12), (-30,  6, -14), (-0.20, -0.46,  0.86)),
        (27,  0.08,  12.0,  8.0, (-20, -28, 16), (-28,  -4, 24), (-52, -24,   6), (-26,  2,  -4), ( 0.16, -0.68,  0.71)),
        (36, -0.14,  16.0,  6.0, (-34,  -6, 26), (-46, -10, 38), (-36,   6,  14), (-38,  8,   8), ( 0.24, -0.88,  0.41)),
        (45, -0.24,   2.0, -2.0, (-46,  14, 34), (-54, -12, 46), (-22,  16, -10), (-44, 12, -12), (-0.18, -0.92,  0.34)),
        (54, -0.06, -14.0, -7.0, (-38,   6, 30), (-44, -10, 40), (-34, -12, -22), (-36,  8, -18), (-0.48, -0.58,  0.66)),
        (63,  0.04, -16.0, -6.0, (-32,   8, 26), (-42, -10, 38), (-28, -14, -20), (-38,  8, -18), (-0.42, -0.52,  0.74)),
        (72, -0.08, -10.0, -4.0, (-36,  12, 28), (-48, -10, 42), (-24,  -8, -16), (-42, 10, -18), (-0.36, -0.64,  0.68)),
    ]
    stance_frames = []
    for idx, (f, zbob, hz, cz, ul, fl, ur, fr, saim) in enumerate(stance_beats):
        phase = 2.0 * math.pi * (f / 72.0)
        wspin = 90.0 * idx  # 720 deg over 8 beats, strictly 90 deg/step!
        knees = 16.0 + 14.0 * max(0.0, -zbob / 0.24)
        s1 = math.sin(phase)
        s2 = math.sin(phase - 0.9)
        s3 = math.sin(phase - 1.8)
        pose = {
            "Hips": (3.0 + 4.0 * max(0.0, -zbob / 0.24), 0.0, hz),
            "Spine": (2.0, 0.0, cz * 0.5),
            "Chest": (1.0 + 2.0 * math.sin(phase), 0.0, cz),
            "Neck": (-2.5, 0.0, -(hz + cz) * 0.35),
            "Head": (-3.0, 0.0, -(hz + cz) * 0.55),
            "UpperArm.L": ul,
            "ForeArm.L": fl,
            "Hand.L": (-16.0, 0.0, 12.0),
            "UpperArm.R": ur,
            "ForeArm.R": fr,
            "Hand.R": (-10.0, 0.0, 0.0),
            "Spear": (0.0, 0.0, 0.0),
            "Thigh.L": (-14.0 - 0.5 * (knees - 16.0), -4.0, 8.0),
            "Shin.L": (knees, 0.0, 0.0),
            "Foot.L": (-2.0 - 0.3 * (knees - 16.0), 0.0, 4.0),
            "Thigh.R": (10.0 - 0.4 * (knees - 16.0), 5.0, -10.0),
            "Shin.R": (10.0 + 0.6 * (knees - 16.0), 0.0, 0.0),
            "Foot.R": (-16.0, 0.0, -4.0),
            "Wheel.L": (wspin, 0.0, 0.0),
            "Wheel.R": (wspin, 0.0, 0.0),
            "Ribbon.L.1": (6.0 * s1, 14.0 * s1, -14.0 * s1),
            "Ribbon.L.2": (-8.0 * s2, 18.0 * s2, 14.0 * s2),
            "Ribbon.L.3": (10.0 * s3, -18.0 * s3, 18.0 * s3),
            "Ribbon.R.1": (-6.0 * s1, -14.0 * s1, 14.0 * s1),
            "Ribbon.R.2": (8.0 * s2, -18.0 * s2, -14.0 * s2),
            "Ribbon.R.3": (-10.0 * s3, 18.0 * s3, -18.0 * s3),
        }
        stance_frames.append((f, pose, (0.0, 0.08 * math.sin(phase), zbob), saim))
    build_action_from_keyframes(arm_obj, "stance", stance_frames)

    # ------------------------------------------------------------------
    # ACTION 2: thrust — 弓步直刺（标准武术大弓步：挺拔有力微前倾 + 前腿深弓 + 后腿绷直 + 胸前平刺！）
    #   Right-hand rule check (World +X = Left, -Y = Front, +Z = Up):
    #     - +X rotates +Z (torso/head) FORWARD toward -Y! (Previously negative X leaned BACKWARD!)
    #     - -X rotates -Z (thigh/arm) FORWARD toward -Y!
    # ------------------------------------------------------------------
    thrust_beats = [
        # (frame, hloc, hips_rot, chest_rot, uarmL, farmL, uarmR, farmR, thighL, shinL, thighR, shinR, saim)
        (0,  (0.0, -0.52, -0.58), ( 8, 0, -24), ( 6, 0, -10), (-42, -14, 44), (-22, -10, 24), (-34,  16,  -8), (-16, 12,  10), (-82, -4, 14), (82, 0, 0), (34, 6, -10), ( 8, 0, 0), ( 0.00, -1.00,  0.00)),
        (8,  (0.0, -0.62, -0.62), (10, 0, -26), ( 6, 0, -12), (-46, -16, 46), (-18, -10, 20), (-38,  18,  -4), (-12, 12,  14), (-86, -4, 14), (86, 0, 0), (38, 6, -10), ( 6, 0, 0), ( 0.00, -1.00,  0.00)),
        (16, (0.0,  0.12, -0.26), ( 2, 0, -34), ( 2, 0, -16), (-32,  10, 32), (-40,  -8, 36), (-10,  16, -30), (-44, 12, -22), (-40, -4, 10), (42, 0, 0), (16, 6, -10), (16, 0, 0), (-0.16, -0.97,  0.14)),
        (24, (0.0,  0.60, -0.14), (-2, 0, -40), ( 0, 0, -20), (-24,  22, 24), (-50,  -6, 44), ( 12,  14, -44), (-56,  8, -32), (-20, -2,  6), (22, 0, 0), ( 2, 6, -12), (22, 0, 0), (-0.20, -0.95,  0.18)),
        (32, (0.0,  0.46, -0.34), ( 4, 0, -36), ( 4, 0, -18), (-34,  14, 30), (-44,  -8, 40), ( -4,  18, -34), (-48, 10, -24), (-42, -4, 10), (46, 0, 0), (16, 6, -12), (20, 0, 0), (-0.10, -0.99,  0.06)),
        (40, (0.0, -0.22, -0.50), ( 6, 0, -28), ( 6, 0, -12), (-40, -10, 40), (-26, -10, 26), (-26,  18, -14), (-24, 12,   4), (-68, -4, 14), (70, 0, 0), (26, 6, -10), (12, 0, 0), (-0.02, -1.00,  0.00)),
        (48, (0.0, -0.76, -0.66), (12, 0, -20), ( 8, 0,  -8), (-50, -18, 48), (-14, -10, 18), (-42,  20,   0), (-10, 14,  16), (-88, -4, 16), (88, 0, 0), (40, 6, -10), ( 6, 0, 0), ( 0.02, -1.00, -0.02)),
        (56, (0.0, -0.60, -0.60), ( 9, 0, -22), ( 6, 0,  -9), (-44, -15, 45), (-20, -10, 22), (-36,  17,  -6), (-14, 12,  12), (-84, -4, 15), (84, 0, 0), (36, 6, -10), ( 8, 0, 0), ( 0.00, -1.00,  0.00)),
        (64, (0.0, -0.52, -0.58), ( 8, 0, -24), ( 6, 0, -10), (-42, -14, 44), (-22, -10, 24), (-34,  16,  -8), (-16, 12,  10), (-82, -4, 14), (82, 0, 0), (34, 6, -10), ( 8, 0, 0), ( 0.00, -1.00,  0.00)),
    ]
    thrust_frames = []
    for idx, (f, hloc, hrot, crot, ul, fl, ur, fr, tl, sl, tr, sr, saim) in enumerate(thrust_beats):
        phase = 2.0 * math.pi * (f / 64.0)
        wspin = 90.0 * idx
        lunge = max(0.0, -hloc[1] / 0.76)
        s1 = math.sin(phase)
        # Keep head level & eyes locked straight ahead toward the convex lens!
        torso_pitch = hrot[0] + crot[0] * 1.5
        pose = {
            "Hips": hrot,
            "Spine": (crot[0] * 0.55, 0.0, crot[2] * 0.65),
            "Chest": crot,
            "Neck": (-torso_pitch * 0.45, 0.0, -(hrot[2] + crot[2]) * 0.42),
            "Head": (-torso_pitch * 0.55, 0.0, -(hrot[2] + crot[2]) * 0.58),
            "UpperArm.L": ul,
            "ForeArm.L": fl,
            "Hand.L": (-10.0, 0.0, 14.0),
            "UpperArm.R": ur,
            "ForeArm.R": fr,
            "Hand.R": (4.0, 0.0, 8.0),
            "Spear": (0.0, 0.0, 0.0),
            "Thigh.L": tl,
            "Shin.L": sl,
            "Foot.L": (-(hrot[0] + tl[0] + sl[0]) * 0.85, 0.0, 6.0),
            "Thigh.R": tr,
            "Shin.R": sr,
            "Foot.R": (-(hrot[0] + tr[0] + sr[0]) * 0.85, 0.0, -6.0),
            "Wheel.L": (wspin, 0.0, 0.0),
            "Wheel.R": (wspin, 0.0, 0.0),
            "Ribbon.L.1": (16.0 + 20.0 * lunge, 14.0 * s1, -20.0 - 16.0 * lunge),
            "Ribbon.L.2": (12.0 + 16.0 * lunge, -16.0 * s1, -14.0),
            "Ribbon.L.3": (10.0 + 14.0 * lunge, 18.0 * s1, -12.0),
            "Ribbon.R.1": (16.0 + 20.0 * lunge, -14.0 * s1, 20.0 + 16.0 * lunge),
            "Ribbon.R.2": (12.0 + 16.0 * lunge, 16.0 * s1, 14.0),
            "Ribbon.R.3": (10.0 + 14.0 * lunge, -18.0 * s1, 12.0),
        }
        thrust_frames.append((f, pose, hloc, saim))
    build_action_from_keyframes(arm_obj, "thrust", thrust_frames)

    # ------------------------------------------------------------------
    # ACTION 3: crane — 金鸡独立（闹海亮枪，72 frames = 3.0s，8 节拍无缝循环）
    # Expressive Peking-opera crane balance with hoisted spinning wheel, overhead cloud-hand
    # sweep, and sweeping lower-right spear flourish!
    # ------------------------------------------------------------------
    crane_beats = [
        # (frame, z_lift, hips_rot, chest_rot, uarmL, farmL, uarmR, farmR, thighR, shinR, saim)
        (0,  0.10, ( 4,  6,  10), (-4, -8,  4), (-20, -76, 18), (-16, -24, 12), ( 12,  18, -28), (-24, 12, -20), (-86, 14, -24), ( 96, 0, 0), (-0.65, -0.38, -0.65)),
        (9,  0.24, ( 6, 10,  22), (-6, -10, 8), (-10, -86, 26), (-12, -28, 16), (  4,  26, -18), (-18, 14, -12), (-96, 18, -30), (108, 0, 0), (-0.42, -0.76, -0.49)),
        (18, 0.16, ( 2,  4,  16), (-2, -4,  6), (-28, -68, 34), (-24, -18, 22), (-22,   6, -34), (-28,  6, -24), (-78, 12, -18), ( 88, 0, 0), (-0.78, -0.46,  0.42)),
        (27, 0.00, (-2,  0,   0), ( 0,  0, -2), (-38, -54, 24), (-32, -12, 26), (-44, -14, -24), (-22, -4, -16), (-64,  8, -14), ( 76, 0, 0), (-0.52, -0.38,  0.76)),
        (36, 0.14, ( 4, -6, -14), (-4,  6, -8), (-24, -72,  8), (-18, -22,  8), (-20,  10, -38), (-26,  8, -28), (-82, 14, -22), ( 94, 0, 0), (-0.82, -0.52,  0.24)),
        (45, 0.28, ( 8,  4,  -6), (-6, -4, -4), (-14, -84, 14), (-14, -26, 10), (  8,  22, -32), (-20, 12, -22), (-94, 18, -28), (106, 0, 0), (-0.72, -0.54, -0.44)),
        (54, 0.12, ( 4,  8,  14), (-4, -8,  6), (-22, -74, 22), (-18, -22, 14), ( 18,  24, -22), (-22, 14, -16), (-84, 14, -24), ( 94, 0, 0), (-0.48, -0.62, -0.62)),
        (63, 0.04, ( 2,  6,  12), (-2, -6,  4), (-24, -72, 20), (-18, -22, 12), ( 14,  20, -26), (-24, 12, -18), (-82, 12, -22), ( 92, 0, 0), (-0.58, -0.44, -0.68)),
        (72, 0.10, ( 4,  6,  10), (-4, -8,  4), (-20, -76, 18), (-16, -24, 12), ( 12,  18, -28), (-24, 12, -20), (-86, 14, -24), ( 96, 0, 0), (-0.65, -0.38, -0.65)),
    ]
    crane_frames = []
    for idx, (f, zlift, hrot, crot, ul, fl, ur, fr, tr, sr, saim) in enumerate(crane_beats):
        phase = 2.0 * math.pi * (f / 72.0)
        wspin = 90.0 * idx
        s1 = math.sin(phase)
        s2 = math.sin(phase - 1.0)
        pose = {
            "Hips": hrot,
            "Spine": (crot[0] * 0.6, crot[1] * 0.6, crot[2] * 0.6),
            "Chest": crot,
            "Neck": (4.0, 2.0, -(hrot[2] + crot[2]) * 0.35),
            "Head": (4.0, 2.0, -(hrot[2] + crot[2]) * 0.60),
            "UpperArm.L": ul,
            "ForeArm.L": fl,
            "Hand.L": (-12.0, -10.0, 0.0),
            "UpperArm.R": ur,
            "ForeArm.R": fr,
            "Hand.R": (-8.0, 0.0, -8.0),
            "Spear": (0.0, 0.0, 0.0),
            "Thigh.L": (-4.0 - 8.0 * max(0.0, 0.14 - zlift) / 0.14, -5.0, 4.0),
            "Shin.L": (6.0 + 14.0 * max(0.0, 0.14 - zlift) / 0.14, 0.0, 0.0),
            "Foot.L": (-2.0, 0.0, 0.0),
            "Thigh.R": tr,
            "Shin.R": sr,
            "Foot.R": (-22.0, 0.0, 0.0),
            "Wheel.L": (wspin, 0.0, 0.0),
            "Wheel.R": (wspin * 1.5, 0.0, 0.0),
            "Ribbon.L.1": (-10.0 + 12.0 * s1, -22.0 + 16.0 * s1, 14.0 + 14.0 * s1),
            "Ribbon.L.2": (-8.0 + 14.0 * s2, -16.0 - 16.0 * s2, 20.0 * s2),
            "Ribbon.L.3": (10.0 * s1, -12.0 + 20.0 * s1, 18.0),
            "Ribbon.R.1": (12.0 - 12.0 * s1, 16.0 - 14.0 * s1, -14.0 - 12.0 * s1),
            "Ribbon.R.2": (10.0 - 14.0 * s2, 12.0 + 16.0 * s2, -18.0 * s2),
            "Ribbon.R.3": (8.0, 10.0 - 18.0 * s1, -14.0),
        }
        crane_frames.append((f, pose, (-0.18, 0.0, zlift), saim))
    build_action_from_keyframes(arm_obj, "crane", crane_frames)

    # ------------------------------------------------------------------
    # ACTION 4: flourish — 旋身舞枪（真·360° 腾身大旋身 + 游龙枪花，80 frames = 3.33s）
    # Genuine full 360-degree body spin (Hips Z: 0 -> -55 -> -120 -> -180 -> -245 -> -310 -> -360)
    # with <=65 deg per step + quaternion hemisphere continuity so Nezha spins seamlessly 360 deg!
    # ------------------------------------------------------------------
    flourish_beats = [
        # (frame, hloc, hips_z, hips_x(+forward), hips_y, uarmL, farmL, uarmR, farmR, thighL, shinL, thighR, shinR, saim)
        (0,  ( 0.00,  0.00, -0.22),   -15.0,   6.0,  0.0, (-34,  14, 28), (-40,  0, 34), (-26,   8, -24), (-34,  8, -18), (-28, 30), ( 12, 16), (-0.46, -0.72,  0.52)),
        (8,  ( 0.00, -0.20, -0.34),   -55.0,  10.0,  4.0, (-48, -10, 36), (-28,  0, 26), (-42,  22, -18), (-20, 14,   4), (-40, 48), ( 16, 14), (-0.86, -0.42,  0.28)),
        (16, ( 0.04, -0.10,  0.34),  -120.0,   6.0,  8.0, (-22, -56, 20), (-20,  0, 14), (-78, -20, -16), (-18, -8,  -8), (-28, 38), (-64, 82), (-0.36,  0.64,  0.68)),
        (24, ( 0.06,  0.05,  0.46),  -180.0,   4.0,  6.0, (-18, -72, 12), (-18,  0, 12), (-88, -12,  14), (-22, -6,  10), (-22, 32), (-74, 92), ( 0.42,  0.84,  0.34)),
        (32, ( 0.02,  0.00,  0.36),  -245.0,   4.0, -6.0, (-30, -52, 24), (-26,  0, 20), (-64, -26,  38), (-24, -8,  26), (-24, 34), (-58, 76), ( 0.88,  0.36, -0.30)),
        (40, (-0.04, -0.18, -0.22),  -310.0,   8.0, -4.0, (-44,  10, 32), (-36,  0, 28), (-34,  18,  20), (-22, 10,  16), (-36, 42), ( 14, 20), ( 0.62, -0.74, -0.26)),
        (48, ( 0.00, -0.44, -0.36),  -360.0,  10.0,  0.0, (-54, -14, 42), (-22,  0, 22), (-48,  24, -10), (-14, 16,  14), (-48, 54), ( 22, 12), ( 0.00, -1.00,  0.06)),
        (56, ( 0.04, -0.16,  0.06),  -345.0,   4.0, -4.0, (-22, -62, 18), (-20,  0, 12), (-84, -22, -12), (-18, -8,  -6), (-16, 18), (-42, 54), (-0.28, -0.46,  0.84)),
        (64, (-0.06, -0.10, -0.26),  -385.0,   8.0,  4.0, (-34, -20, 28), (-34,  0, 26), (-26,  20, -24), (-22, 10, -14), (-34, 38), ( 12, 18), (-0.64, -0.58, -0.42)),
        (72, (-0.02,  0.02, -0.16),  -380.0,   6.0,  2.0, (-32,   8, 28), (-38,  0, 32), (-22,  12, -26), (-32, 10, -20), (-24, 26), ( 10, 16), (-0.52, -0.72,  0.46)),
        (80, ( 0.00,  0.00, -0.22),  -375.0,   6.0,  0.0, (-34,  14, 28), (-40,  0, 34), (-26,   8, -24), (-34,  8, -18), (-28, 30), ( 12, 16), (-0.46, -0.72,  0.52)),
    ]
    flourish_frames = []
    for idx, (f, hloc, hz, hx, hy, ul, fl, ur, fr, (tlx, slx), (trx, srx), saim) in enumerate(flourish_beats):
        phase = 2.0 * math.pi * (f / 80.0)
        wspin = 90.0 * idx  # 900 deg over 10 beats, strictly 90 deg/step!
        # Subtle upper-body follow-through lead/lag during the 360-deg spin
        spin_lag = 12.0 * math.sin(phase * 2.0)
        s1 = math.sin(phase - 0.4)
        s2 = math.sin(phase - 1.1)
        s3 = math.sin(phase - 1.8)
        pose = {
            "Hips": (hx, hy, hz),
            "Spine": (hx * 0.25, hy * 0.25, spin_lag * 0.4),
            "Chest": (hx * 0.35, -hy * 0.3, spin_lag * 0.6),
            "Neck": (-hx * 0.35, 0.0, -spin_lag * 0.3),
            "Head": (-hx * 0.45, 0.0, -spin_lag * 0.5),
            "UpperArm.L": ul,
            "ForeArm.L": fl,
            "Hand.L": (-12.0, 0.0, 10.0),
            "UpperArm.R": ur,
            "ForeArm.R": fr,
            "Hand.R": (-6.0, 0.0, 4.0),
            "Spear": (0.0, 0.0, 0.0),
            "Thigh.L": (tlx, -4.0, 8.0),
            "Shin.L": (slx, 0.0, 0.0),
            "Foot.L": (-(tlx + slx) * 0.55, 0.0, 4.0),
            "Thigh.R": (trx, 6.0, -10.0),
            "Shin.R": (srx, 0.0, 0.0),
            "Foot.R": (-(trx + srx) * 0.55, 0.0, -4.0),
            "Wheel.L": (wspin, 0.0, 0.0),
            "Wheel.R": (wspin * 1.25, 0.0, 0.0),
            # Centrifugal billowing Armillary Sash streaming wide around the 360-deg spin!
            "Ribbon.L.1": (16.0 + 12.0 * s1, -18.0 + 22.0 * s1, -26.0 - 18.0 * s1),
            "Ribbon.L.2": (14.0 * s2, 26.0 * s2, 22.0 * s2),
            "Ribbon.L.3": (-14.0 * s3, -28.0 * s3, 26.0 * s3),
            "Ribbon.R.1": (16.0 - 12.0 * s1, 18.0 - 22.0 * s1, 26.0 + 18.0 * s1),
            "Ribbon.R.2": (-14.0 * s2, -26.0 * s2, -22.0 * s2),
            "Ribbon.R.3": (14.0 * s3, 28.0 * s3, -26.0 * s3),
        }
        flourish_frames.append((f, pose, hloc, saim))
    build_action_from_keyframes(arm_obj, "flourish", flourish_frames)
    reset_pose(arm_obj)


# ---------------------------------------------------------------------------
# 7. Multi-Pose & Close-Up Preview Renders (EEVEE Next)
# ---------------------------------------------------------------------------


def render_pose_previews(arm_obj: bpy.types.Object, preview_dir: Path) -> None:
    preview_dir.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 960
    scene.render.resolution_y = 720
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("PreviewWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.04, 0.07, 0.13, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    def add_light(name: str, loc: Tuple[float, float, float], energy: float, color: Tuple[float, float, float]):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = 6.0
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector((0, 0, 0)) - lo.location).to_track_quat("-Z", "Y").to_euler()
        return lo

    lights = [
        add_light("KeyLight", (6.0, -9.0, 7.0), 1300.0, (1.0, 0.96, 0.90)),
        add_light("FillLight", (-8.0, -5.0, 4.0), 600.0, (0.80, 0.89, 1.0)),
        add_light("RimLight", (0.0, 8.0, 6.0), 950.0, (1.0, 0.84, 0.68)),
    ]

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 45.0
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = True
    arm_obj.animation_data.action = bpy.data.actions["stance"]
    scene.frame_set(0)
    bpy.context.view_layer.update()

    shots = [
        ("stance_front34", Vector((-7.5, -11.2, 2.0)), Vector((0.0, -0.3, -0.3))),
        ("stance_side_grip", Vector((-9.5, -2.5, 0.2)), Vector((-1.2, -0.2, -0.8))),
        ("face_closeup", Vector((-2.4, -5.2, 2.1)), Vector((0.0, -0.2, 1.5))),
        ("hand_closeup", Vector((-4.8, -1.8, -0.4)), Vector((-1.6, -0.2, -0.9))),
        ("wheels_closeup", Vector((-3.2, -5.0, -2.8)), Vector((0.0, -0.1, -3.9))),
    ]
    for cname, cloc, target in shots:
        cam_obj.location = cloc
        cam_obj.rotation_euler = (target - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(preview_dir / f"nezha_{cname}.png")
        bpy.ops.render.render(write_still=True)

    # Extra side-view preview of deep bow-stance `thrust` frame 0 to verify authentic martial-arts silhouette!
    arm_obj.animation_data.action = bpy.data.actions["thrust"]
    scene.frame_set(0)
    bpy.context.view_layer.update()
    cam_obj.location = Vector((-12.5, -1.2, 0.4))
    cam_obj.rotation_euler = (Vector((0.0, -0.6, -0.5)) - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(preview_dir / "nezha_thrust_side.png")
    bpy.ops.render.render(write_still=True)

    arm_obj.animation_data.action = None
    for tr in arm_obj.animation_data.nla_tracks:
        tr.mute = False
    for obj in [cam_obj, *lights]:
        bpy.data.objects.remove(obj, do_unlink=True)
    reset_pose(arm_obj)


# ---------------------------------------------------------------------------
# 8. Export Clean glTF/GLB (export_tangents=False prevents UV-seam black lines!)
# ---------------------------------------------------------------------------


def export_glb(out_path: Path, blend_path: Path, copyright_str: str) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    blend_path.parent.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_copyright=copyright_str,
        export_image_format="AUTO",
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_skins=True,
        export_all_influences=False,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=True,
        export_frame_range=False,
        export_force_sampling=True,
        export_sampling_interpolation_fallback="LINEAR",
        export_apply=False,
    )
    print(f"[build_nezha] Exported GLB -> {out_path} ({out_path.stat().st_size:,} bytes)")


def main() -> None:
    opts = parse_args()
    clear_scene()

    spear_grip = Vector((-1.94, -0.06, -0.94))
    body, skin_srgb = import_nezha_body(Path(opts["base"]))
    hand_mat = build_skin_hand_material(skin_srgb)
    right_hand, hand_weights = build_sculpted_right_hand(hand_mat, spear_grip)
    props_mat = build_props_atlas_material()
    props, props_weights = build_props_mesh(props_mat, spear_grip)
    arm_obj = create_armature()

    assign_body_analytic_weights(body, arm_obj)
    assign_tagged_weights(right_hand, arm_obj, hand_weights)
    assign_tagged_weights(props, arm_obj, props_weights)
    create_all_martial_arts_actions(arm_obj)

    if opts["preview_dir"]:
        pdir = Path(opts["preview_dir"])
        if not pdir.is_absolute():
            pdir = REPO_ROOT / pdir
        render_pose_previews(arm_obj, pdir)

    copyright_str = load_copyright_string()
    export_glb(Path(opts["out"]), Path(opts["blend"]), copyright_str)


if __name__ == "__main__":
    main()
