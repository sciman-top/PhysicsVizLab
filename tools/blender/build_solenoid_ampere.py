"""Build high-fidelity 3D Solenoid & Ampère's Right-Hand Rule apparatus GLB (Blender 4.5 LTS).

Uses the CC0 MakeHuman / MPFB2 anatomical human right hand + lower forearm mesh
(`vendor-mpfb2-hand-right.blend`, extracted from `makehumancommunity/mpfb2` CC0 base.obj,
rig.default.json, and weights.default.json) with:
  1. Slender, harmonious hand-model finger proportions (gracefully elongated phalanges so
     BOTH middle and distal phalanges of all four fingers wrap clearly onto the front +Z face
     for instant classroom readability) + Dual-Quaternion volume preservation
  2. Sculpted recessed nail-bed pockets with overhanging cuticle/paronychial folds +
     independent 3D volumetric arched keratin fingernail plates (`RightHand_Nails_Mesh`)
     with realistic C-curve convexity and subtly detached distal free edges
  3. Seamless 3D chromophore skin synthesis (2048x2048 Albedo with palmar-dorsal demarcation,
     oxygenated hemoglobin perfusion, subtle dorsal venous undertone; 1024x1024 silky micro-relief
     Normal & dual-lobe sebum ORM; 512x512 raytraced tissue Thickness/SSS map)
  4. Sleek surface-hugging dorsal crimson current lines extending continuously from each
     finger root (MCP knuckle base) all the way over the 3D nail to the distal fingertip

Assemblies exported (aligned to Three.js Y-up via glTF auto-conversion):
  1. SolenoidBobbin_Assembly — Warm phenolic/kraft hollow winding tube with brass trim rings & plaque
  2. IronCore_Assembly       — Machined cylindrical soft-iron core with chamfered ends & lathe trim
  3. RightHand_Assembly      — Classroom-readable slender anatomical 3D RIGHT HAND + 3D nails + sleek dorsal arrows
  4. Compass_Assembly        — Precision lab 3D magnetic compass (brass ring, red N / blue S needle)

Coordinate contract:
  (x, y, z)_three  <->  (x, -z, y)_blender
"""

from __future__ import annotations

import json
import hashlib
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import create_principled_material  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "assets" / "models" / "solenoid-ampere"
VENDOR_HAND_BLEND = OUT_DIR / "vendor-mpfb2-hand-right.blend"
BLEND_PATH = OUT_DIR / "solenoid-ampere.blend"
GLB_PATH = OUT_DIR / "solenoid-ampere.glb"
SOURCE_PATH = OUT_DIR / "solenoid-ampere.source.json"
PLAQUE_PATH = ROOT / "assets" / "nameplates" / "magnetic-field-plaque.png"

# Single-source dimensions matching src/domain/solenoidAmpere.ts
CORE_RADIUS = 0.42
BOBBIN_INNER_RADIUS = 0.376
IRON_CORE_RADIUS = 0.368
CORE_HALF_LEN = 1.34
COIL_RADIUS = 0.502
WIRE_RADIUS = 0.066
COIL_HALF_LEN = 0.92625
WIRE_OUTER_ENVELOPE = COIL_RADIUS + WIRE_RADIUS  # 0.568


def to_blender(x: float, y: float, z: float) -> Vector:
    return Vector((x, -z, y))


def to_three(v: Vector) -> Vector:
    return Vector((v.x, v.z, -v.y))


def reset_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for pool in (
        bpy.data.meshes,
        bpy.data.curves,
        bpy.data.materials,
        bpy.data.images,
        bpy.data.cameras,
        bpy.data.lights,
        bpy.data.armatures,
    ):
        for item in list(pool):
            if item.users == 0:
                pool.remove(item)


def ensure_uv_box(obj: bpy.types.Object, scale: float = 0.5) -> None:
    if obj.type != "MESH" or not obj.data.polygons:
        return
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        nx, ny, nz = abs(poly.normal.x), abs(poly.normal.y), abs(poly.normal.z)
        for loop_idx in poly.loop_indices:
            co = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
            if nz >= nx and nz >= ny:
                u, v = co.x * scale, co.y * scale
            elif nx >= ny and nx >= nz:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            uv_layer[loop_idx].uv = (u, v)


def set_smooth_with_sharp_edges(obj: bpy.types.Object, angle_deg: float = 34.0) -> None:
    if obj.type != "MESH":
        return
    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = True
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.edges.ensure_lookup_table()
    thresh = math.radians(angle_deg)
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh:
            e.smooth = False
        else:
            e.smooth = True
    bm.to_mesh(mesh)
    bm.free()

    mod = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
    mod.mode = "FACE_AREA"
    mod.weight = 50
    mod.keep_sharp = True


def make_empty(name: str, parent: bpy.types.Object | None = None) -> bpy.types.Object:
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def link_mesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    materials: list[bpy.types.Material],
    parent: bpy.types.Object | None = None,
    smooth_angle: float | None = 34.0,
) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for mat in materials:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent
    ensure_uv_box(obj)
    if smooth_angle is not None:
        set_smooth_with_sharp_edges(obj, smooth_angle)
    else:
        for poly in obj.data.polygons:
            poly.use_smooth = True
    return obj


def make_custom_material(
    name: str,
    base_color: tuple[float, float, float, float],
    metallic: float = 0.0,
    roughness: float = 0.4,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.2,
    emission_color: tuple[float, float, float, float] | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat_weight
        if "Coat Roughness" in bsdf.inputs:
            bsdf.inputs["Coat Roughness"].default_value = coat_roughness
        if emission_color is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def write_png_rgb_np(path: Path, rgb_u8: np.ndarray) -> None:
    """Write a lossless 8-bit RGB PNG from a (H, W, 3) uint8 numpy array (row 0 = top)."""
    import struct
    import zlib

    h, w, _ = rgb_u8.shape
    raw = b"".join(b"\x00" + rgb_u8[y].tobytes() for y in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def bake_hand_ao_cycles(
    obj: bpy.types.Object,
    tex_size: int = 1024,
    occluder_radius: float | None = None,
    occluder_half_len: float = 1.05,
    extra_occluders: list[bpy.types.Object] | None = None,
) -> np.ndarray:
    """Bake real raytraced Ambient Occlusion in Blender Cycles onto the hand's active UVMap.
    Includes a temporary proxy cylinder for the solenoid envelope plus the 3D volumetric
    fingernail plates (`extra_occluders`) so nail folds, hyponychium under-edges, palmar pads,
    and finger crevices receive physically grounded contact occlusion."""
    scene = bpy.context.scene
    prev_engine = scene.render.engine
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = False
    scene.world = scene.world or bpy.data.worlds.new("BakeWorld")

    proxy_obj = None
    if occluder_radius is not None:
        bm_occ = bmesh.new()
        segs = 56
        r0 = occluder_radius - 0.004
        rings = [
            [
                bm_occ.verts.new(to_blender(px, r0 * math.sin(math.tau * s / segs), r0 * math.cos(math.tau * s / segs)))
                for s in range(segs)
            ]
            for px in (-occluder_half_len, occluder_half_len)
        ]
        for s in range(segs):
            sn = (s + 1) % segs
            bm_occ.faces.new((rings[0][s], rings[1][s], rings[1][sn], rings[0][sn]))
        bmesh.ops.recalc_face_normals(bm_occ, faces=bm_occ.faces)
        occ_mesh = bpy.data.meshes.new("Temp_Coil_AO_Proxy")
        bm_occ.to_mesh(occ_mesh)
        bm_occ.free()
        proxy_obj = bpy.data.objects.new("Temp_Coil_AO_Proxy", occ_mesh)
        scene.collection.objects.link(proxy_obj)

    for eo in extra_occluders or []:
        eo.hide_render = False

    bake_img = bpy.data.images.new("Temp_Hand_AO_Bake", width=tex_size, height=tex_size, alpha=False)
    bake_img.colorspace_settings.name = "Non-Color"

    mat = bpy.data.materials.new("Temp_Bake_Mat")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()
    out_n = nodes.new("ShaderNodeOutputMaterial")
    ao_n = nodes.new("ShaderNodeAmbientOcclusion")
    ao_n.samples = 28
    ao_n.inputs["Distance"].default_value = 0.30
    emit_n = nodes.new("ShaderNodeEmission")
    links.new(ao_n.outputs["AO"], emit_n.inputs["Color"])
    links.new(emit_n.outputs["Emission"], out_n.inputs["Surface"])

    tex_n = nodes.new("ShaderNodeTexImage")
    tex_n.image = bake_img
    nodes.active = tex_n

    prev_mats = list(obj.data.materials)
    obj.data.materials.clear()
    obj.data.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bpy.ops.object.bake(type="EMIT", margin=10, use_clear=True)

    px = np.array(bake_img.pixels[:], dtype=np.float32).reshape((tex_size, tex_size, 4))
    ao_grid = np.flipud(px[:, :, 0]).copy()

    if proxy_obj is not None:
        occ_m = proxy_obj.data
        bpy.data.objects.remove(proxy_obj, do_unlink=True)
        bpy.data.meshes.remove(occ_m)

    obj.data.materials.clear()
    for pm in prev_mats:
        obj.data.materials.append(pm)
    bpy.data.materials.remove(mat)
    bpy.data.images.remove(bake_img)
    scene.render.engine = prev_engine
    return np.clip(ao_grid, 0.0, 1.0)


def repack_hand_uv_high_density(baked_mesh: bpy.types.Mesh) -> None:
    """Repack `UVMap` so the right hand + 5 fingers fill >84% of the texture canvas
    with clean non-overlapping islands and non-degenerate polar wrist endcap UVs."""
    if not baked_mesh.uv_layers:
        baked_mesh.uv_layers.new(name="UVMap")

    base_uv = baked_mesh.uv_layers[0]
    base_uv.name = "UVMap"

    hand_loops: list[int] = []
    arm_loops: list[int] = []
    cap_loops: list[int] = []

    for poly in baked_mesh.polygons:
        uvs_p = [base_uv.data[li].uv for li in poly.loop_indices]
        v_avg = sum(uv[1] for uv in uvs_p) / len(uvs_p)
        if v_avg > 0.66:
            cap_loops.extend(poly.loop_indices)
        elif v_avg < 0.44:
            hand_loops.extend(poly.loop_indices)
        else:
            arm_loops.extend(poly.loop_indices)

    if hand_loops:
        hu = [base_uv.data[li].uv[0] for li in hand_loops]
        hv = [base_uv.data[li].uv[1] for li in hand_loops]
        hu0, hu1 = min(hu), max(hu)
        hv0, hv1 = min(hv), max(hv)
        span = max(1e-5, max(hu1 - hu0, (hv1 - hv0) * 1.12))
        for li in hand_loops:
            u, v = base_uv.data[li].uv
            nu = 0.035 + ((u - hu0) / span) * 0.92
            nv = 0.028 + ((v - hv0) / span) * 0.785
            base_uv.data[li].uv = (min(0.970, max(0.025, nu)), min(0.820, max(0.025, nv)))

    if arm_loops:
        au = [base_uv.data[li].uv[0] for li in arm_loops]
        av = [base_uv.data[li].uv[1] for li in arm_loops]
        au0, au1 = min(au), max(au)
        av0, av1 = min(av), max(av)
        du = max(1e-5, au1 - au0)
        dv = max(1e-5, av1 - av0)
        for li in arm_loops:
            u, v = base_uv.data[li].uv
            base_uv.data[li].uv = (0.045 + ((u - au0) / du) * 0.48, 0.868 + ((v - av0) / dv) * 0.105)

    if cap_loops:
        cu = [base_uv.data[li].uv[0] for li in cap_loops]
        cv = [base_uv.data[li].uv[1] for li in cap_loops]
        cu0, cu1 = min(cu), max(cu)
        cv0, cv1 = min(cv), max(cv)
        c_span = max(1e-5, max(cu1 - cu0, cv1 - cv0))
        for li in cap_loops:
            u, v = base_uv.data[li].uv
            base_uv.data[li].uv = (
                0.700 + ((u - cu0) / c_span) * 0.220,
                0.868 + ((v - cv0) / c_span) * 0.105,
            )

    baked_mesh.uv_layers["UVMap"].active = True
    baked_mesh.uv_layers["UVMap"].active_render = True


def _voronoi_epidermal_micro_relief(tex_size: int, cells_n: int, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """Generate ultra-fine, silky human epidermal micro-relief (delicate cristae cutis
    plateaus & shallow sulci cutis micro-lines that softly diffuse grazing specular
    highlights without any coarse sandpaper/orange-peel grain)."""
    rng = np.random.default_rng(seed)
    jitter = rng.uniform(0.18, 0.82, size=(cells_n, cells_n, 2)).astype(np.float32)

    coords = np.linspace(0.0, float(cells_n), tex_size, endpoint=False, dtype=np.float32)
    gx, gy = np.meshgrid(coords, coords)
    ix = np.floor(gx).astype(np.int32)
    iy = np.floor(gy).astype(np.int32)
    fx = gx - ix
    fy = gy - iy

    f1 = np.full((tex_size, tex_size), 1e9, dtype=np.float32)
    f2 = np.full((tex_size, tex_size), 1e9, dtype=np.float32)

    for dy in (-1, 0, 1):
        ny = (iy + dy) % cells_n
        for dx in (-1, 0, 1):
            nx = (ix + dx) % cells_n
            jx = jitter[ny, nx, 0] + float(dx) - fx
            jy = jitter[ny, nx, 1] + float(dy) - fy
            d = np.sqrt(jx * jx + jy * jy)
            swap1 = d < f1
            f2 = np.where(swap1, f1, np.minimum(f2, d))
            f1 = np.where(swap1, d, f1)

    edge_dist = f2 - f1
    sulci = np.exp(-((edge_dist / 0.11) ** 1.65)).astype(np.float32)
    plateau = np.clip(1.0 - f1 * 0.95, 0.0, 1.0)
    height = plateau * 0.24 - sulci * 0.52
    return height, sulci


def _eval_3d_subdermal_mottle(pts: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Evaluate seamless 3D spatial multi-frequency subdermal melanin & capillary hemoglobin
    variation directly on vertex 3D coordinates (zero UV seams, zero 290px block artifacts)."""
    x, y, z = pts[:, 0], pts[:, 1], pts[:, 2]
    # Smooth band-limited 3D trigonometric hash fields at macroscopic & mesoscopic scales
    blood_low = (
        np.sin(x * 7.3 + y * 5.1 - z * 6.7 + 0.4) * 0.42
        + np.sin(-x * 11.9 + y * 9.4 + z * 8.2 + 1.7) * 0.34
        + np.sin(x * 17.5 - y * 15.2 + z * 13.8 + 2.9) * 0.24
    )
    blood_mid = (
        np.sin(x * 29.0 + y * 24.5 + z * 31.2 + 0.8) * 0.55
        + np.sin(-x * 41.3 + y * 37.8 - z * 34.6 + 2.1) * 0.45
    )
    melanin_var = (
        np.sin(x * 6.1 - y * 8.3 + z * 5.4 + 1.1) * 0.60
        + np.sin(x * 14.7 + y * 12.1 - z * 16.3 + 2.5) * 0.40
    )
    return (0.68 * blood_low + 0.32 * blood_mid).astype(np.float32), melanin_var.astype(np.float32)


def compute_vertex_raytraced_translucency(obj: bpy.types.Object) -> np.ndarray:
    """Measure real 3D tissue penetration thickness at every vertex via 5-ray inward cone
    raycasting (`obj.ray_cast`), returning normalized subsurface translucency in [0.08, 0.96]
    (high in thin fingertips, finger webs, lateral margins & nail folds; low in thick palm/wrist)."""
    mesh = obj.data
    n_verts = len(mesh.vertices)
    trans = np.full(n_verts, 0.28, dtype=np.float32)
    cone_tan = 0.28  # ~15.6 deg half-angle cone for smooth physically averaged scatter thickness

    for vi, v in enumerate(mesh.vertices):
        nrm = v.normal.normalized() if v.normal.length > 1e-6 else Vector((0.0, 0.0, 1.0))
        inward = -nrm
        ref = Vector((1.0, 0.0, 0.0)) if abs(inward.x) < 0.85 else Vector((0.0, 1.0, 0.0))
        t1 = (ref - inward * ref.dot(inward)).normalized()
        t2 = inward.cross(t1).normalized()
        origin = v.co + inward * 0.0035

        dirs = [
            inward,
            (inward + t1 * cone_tan).normalized(),
            (inward - t1 * cone_tan).normalized(),
            (inward + t2 * cone_tan).normalized(),
            (inward - t2 * cone_tan).normalized(),
        ]
        dists: list[float] = []
        for d in dirs:
            hit, loc, _, _ = obj.ray_cast(origin, d, distance=0.85)
            if hit:
                dists.append(max(0.015, (loc - v.co).length))
        if dists:
            # Median thickness across cone prevents grazing edge spikes while capturing thin finger tips/margins
            d_med = float(np.median(dists))
            # Exponential Beer-Lambert dermal attenuation (characteristic scatter scale ~0.185 scene units)
            tr = math.exp(-d_med / 0.185)
            trans[vi] = float(np.clip(0.08 + 0.90 * tr, 0.08, 0.96))

    # 3-pass mesh-edge Laplacian smooth eliminates any ray-grazing contour stair-stepping
    adj: list[list[int]] = [[] for _ in range(n_verts)]
    for e in mesh.edges:
        v0, v1 = e.vertices[0], e.vertices[1]
        adj[v0].append(v1)
        adj[v1].append(v0)
    for _ in range(3):
        nxt = trans.copy()
        for vi, nbrs in enumerate(adj):
            if nbrs:
                nxt[vi] = 0.45 * trans[vi] + 0.55 * float(np.mean(trans[nbrs]))
        trans = nxt
    return trans


def bake_anatomical_skin_textures(
    obj: bpy.types.Object,
    nails_obj: bpy.types.Object,
    joints: dict[str, Vector],
    joint_tails: dict[str, Vector],
    bone_dorsal_dirs: dict[str, Vector],
    albedo_size: int = 2048,
    detail_size: int = 1024,
    sss_size: int = 512,
) -> tuple[Path, Path, Path, Path]:
    """Synthesize seamless, artifact-free close-up human hand PBR + Subsurface Thickness maps:
      - 2048x2048 Albedo (sRGB): 3D chromophore skin synthesis (melanin + oxygenated hemoglobin
        perfusion + palmar-dorsal demarcation + subtle dorsal venous cool undertone), ZERO 290px
        full-body upscaling blur and ZERO flat painted fingertip caps!
      - 1024x1024 ORM (Linear): R = Cycles raytraced AO (including 3D nail-fold & coil occlusion),
        G = Supple dual-lobe sebum micro-roughness, B = 0
      - 1024x1024 Tangent Normal (Linear, OpenGL +Y): Silky smooth young epidermis with delicate
        elliptical knuckle flexion micro-creases and natural palm lines (zero sandpaper noise!)
      - 512x512 SSS Map (sRGB/Non-Color via Sheen Tint): R = Raytraced tissue translucency,
        G = Capillary hemoglobin perfusion, B = Subsurface wrap weight."""
    # 1) Raytraced Cycles AO at full 1024x1024 with BOTH coil proxy and 3D fingernails present!
    ao_1024 = bake_hand_ao_cycles(
        obj,
        tex_size=detail_size,
        occluder_radius=WIRE_OUTER_ENVELOPE,
        extra_occluders=[nails_obj],
    )
    # Keep skin crevices warm and alive (never sooty black)
    ao_detail = np.clip(0.32 + 0.68 * (ao_1024 ** 0.80), 0.30, 1.0)

    # Temporarily hide nails during single-object attribute emission baking on `obj`
    nails_obj.hide_render = True

    # 2) Compute real 3D raytraced tissue translucency + seamless 3D subdermal chromophore fields
    mesh = obj.data
    n_verts = len(mesh.vertices)
    vert_trans = compute_vertex_raytraced_translucency(obj)
    pts_three = np.array([tuple(to_three(v.co)) for v in mesh.vertices], dtype=np.float32)
    blood_mottle_v, melanin_mottle_v = _eval_3d_subdermal_mottle(pts_three)

    mesh.color_attributes.new(name="AnatZone", type="FLOAT_COLOR", domain="CORNER")
    mesh.color_attributes.new(name="AnatFold", type="FLOAT_COLOR", domain="CORNER")
    mesh.color_attributes.new(name="AnatSss", type="FLOAT_COLOR", domain="CORNER")
    mesh.color_attributes.new(name="AnatOcc", type="FLOAT_COLOR", domain="CORNER")
    vcol_zone = mesh.color_attributes["AnatZone"]
    vcol_fold = mesh.color_attributes["AnatFold"]
    vcol_sss = mesh.color_attributes["AnatSss"]
    vcol_occ = mesh.color_attributes["AnatOcc"]

    distal_bones = ["finger1-3.R", "finger2-3.R", "finger3-3.R", "finger4-3.R", "finger5-3.R"]
    pip_dip_bones = [
        "finger2-2.R", "finger2-3.R",
        "finger3-2.R", "finger3-3.R",
        "finger4-2.R", "finger4-3.R",
        "finger5-2.R", "finger5-3.R",
        "finger1-2.R", "finger1-3.R",
    ]
    mcp_bones = ["finger2-1.R", "finger3-1.R", "finger4-1.R", "finger5-1.R"]
    all_finger_bones = [f"finger{f}-{j}.R" for f in range(1, 6) for j in range(1, 4)]

    tip_pts = [joint_tails[b] for b in distal_bones if b in joint_tails]
    wrist_p = joints.get("wrist.R", Vector((0.0, -0.8, -0.7)))
    palm_c = wrist_p.lerp(joints.get("finger3-1.R", Vector((0.0, 0.2, -0.5))), 0.56)

    # Identify forearm cut-cap vertices from UV island (u > 0.66, v > 0.84) and compute a smooth 3D
    # spatial falloff across the bevel + forearm collar so the cut seam is 100% invisible!
    uv_active = mesh.uv_layers["UVMap"].data
    cap_v_set: set[int] = set()
    for poly in mesh.polygons:
        if all(uv_active[li].uv[0] > 0.66 and uv_active[li].uv[1] > 0.84 for li in poly.loop_indices):
            for li in poly.loop_indices:
                cap_v_set.add(mesh.loops[li].vertex_index)
    cap_pts_3d = [pts_three[vi] for vi in cap_v_set]
    if cap_pts_3d:
        cap_arr = np.array(cap_pts_3d, dtype=np.float32)
        cap_centroid = np.mean(cap_arr, axis=0)
        arm_dir_v = (Vector(tuple(cap_centroid)) - wrist_p)
        arm_ax = np.array(tuple(arm_dir_v.normalized() if arm_dir_v.length > 1e-5 else Vector((0.0, -0.8, -0.6))), dtype=np.float32)
        cap_ax_max = float(np.max((pts_three - wrist_p[:]) @ arm_ax))
        ax_proj = (pts_three - np.array([wrist_p.x, wrist_p.y, wrist_p.z], dtype=np.float32)) @ arm_ax
        # Smooth 0.0 on forearm cap/bevel -> 1.0 further up wrist/hand over 0.24 scene units
        t_cap = np.clip((cap_ax_max - ax_proj - 0.025) / 0.22, 0.0, 1.0)
        cap_relief_v = (t_cap * t_cap * (3.0 - 2.0 * t_cap)).astype(np.float32)
    else:
        cap_relief_v = np.ones(n_verts, dtype=np.float32)

    # Precompute true posed bone frames for accurate palmar-dorsal demarcation & knuckle creases
    bone_segments: list[tuple[Vector, Vector, Vector]] = []
    for bn in all_finger_bones:
        if bn in joints and bn in joint_tails:
            bone_segments.append((
                joints[bn],
                joint_tails[bn],
                bone_dorsal_dirs.get(bn, Vector((0.0, 1.0, 0.0))),
            ))
    palm_dorsal_dir = sum(
        (bone_dorsal_dirs.get(mb, Vector((0.0, 0.2, -0.95))) for mb in mcp_bones),
        Vector((0.0, 0.0, 0.0)),
    ).normalized()

    joint_frames: list[tuple[Vector, Vector, Vector, Vector, float, bool]] = []
    for bname in pip_dip_bones + mcp_bones:
        if bname in joints and bname in joint_tails:
            jp = joints[bname]
            tp = joint_tails[bname]
            b_ax = (tp - jp).normalized()
            dor = bone_dorsal_dirs.get(bname, Vector((0.0, 1.0, 0.0)))
            dor = (dor - b_ax * dor.dot(b_ax))
            dor = dor.normalized() if dor.length > 1e-4 else Vector((0.0, 1.0, 0.0))
            lat = b_ax.cross(dor).normalized()
            is_mcp = bname in mcp_bones
            joint_frames.append((jp, b_ax, dor, lat, (tp - jp).length, is_mcp))

    nail_fold_frames: list[tuple[Vector, Vector, Vector, float]] = []
    for db in distal_bones:
        if db in joints and db in joint_tails:
            h = joints[db]
            t = joint_tails[db]
            dor = bone_dorsal_dirs.get(db, Vector((0.0, 1.0, 0.0)))
            nail_fold_frames.append((h, (t - h).normalized(), dor, max(1e-4, (t - h).length)))

    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            v = mesh.vertices[vi]
            p3 = to_three(v.co)
            n3 = to_three(v.normal).normalized()

            # True anatomical dorsal (1.0) vs palmar (0.0) orientation from nearest posed bone dorsal vector
            best_d2 = 1e9
            loc_dor = palm_dorsal_dir
            for s_a, s_b, s_dor in bone_segments:
                ab = s_b - s_a
                ab2 = max(1e-8, ab.length_squared)
                u_seg = max(0.0, min(1.0, (p3 - s_a).dot(ab) / ab2))
                d2 = (p3 - (s_a + ab * u_seg)).length_squared
                if d2 < best_d2:
                    best_d2 = d2
                    loc_dor = s_dor
            if best_d2 > 0.065:
                w_blend = min(1.0, (best_d2 - 0.065) / 0.14)
                loc_dor = loc_dor.lerp(palm_dorsal_dir, w_blend).normalized()
            # Smooth anatomical palmar-dorsal demarcation transition along lateral finger/palm border
            nd = n3.dot(loc_dor)
            is_dorsal = max(0.0, min(1.0, 0.5 + 0.58 * nd))

            # Capillary hemoglobin blush: warm rosy fingertips, finger pads, knuckles & periungual nail folds
            d_tip = min((p3 - tp).length for tp in tip_pts) if tip_pts else 1.0
            tip_blush = max(0.0, 1.0 - d_tip / 0.34) ** 1.35

            knk_blush = 0.0
            shaft_blanch = 0.0
            dorsal_wrinkle = 0.0
            palmar_crease = 0.0

            # Gentle physiological tension blanching on stretched dorsal phalanx shafts between joints
            for s_a, s_b, s_dor in bone_segments:
                ab = s_b - s_a
                slen = max(1e-5, ab.length)
                b_u = (p3 - s_a).dot(ab / slen) / slen
                if 0.24 <= b_u <= 0.76 and n3.dot(s_dor) > 0.35:
                    perp = ((p3 - s_a) - (ab / slen) * (b_u * slen)).length
                    if perp < slen * 0.55:
                        bell = math.sin(math.pi * ((b_u - 0.24) / 0.52))
                        shaft_blanch = max(shaft_blanch, bell * max(0.0, n3.dot(s_dor)) * 0.55)

            for jp, b_ax, dor, lat, seg_l, is_mcp in joint_frames:
                rel = p3 - jp
                dist = rel.length
                if dist < 0.26:
                    ax_d = rel.dot(b_ax)
                    lt_d = rel.dot(lat)
                    dr_d = rel.dot(dor)
                    if dr_d > 0.0:
                        kb = max(0.0, 1.0 - dist / (0.21 if is_mcp else 0.155)) ** 1.45
                        knk_blush = max(knk_blush, kb * (0.58 if is_mcp else 0.85))
                    # Delicate elliptical dorsal knuckle flexion micro-folds (3-4 natural creases!)
                    ax_span = 0.072 if not is_mcp else 0.092
                    lt_span = 0.092 if not is_mcp else 0.112
                    ell_r = math.hypot(ax_d / ax_span, lt_d / lt_span)
                    if ell_r < 1.04 and n3.dot(dor) > 0.18:
                        env = (1.0 - min(1.0, ell_r)) ** 1.35
                        freq = 3.2 * math.tau / ax_span
                        wave = 0.5 + 0.5 * math.cos(ax_d * freq + 0.42 * (lt_d / lt_span) ** 2)
                        ridge = (wave ** 2.3) * env * (0.48 if is_mcp else 0.88)
                        dorsal_wrinkle = max(dorsal_wrinkle, ridge)
                    # Natural palmar interphalangeal joint flexion crease
                    if dr_d < -0.01 and abs(ax_d) < 0.040 and abs(lt_d) < 0.095 and n3.dot(dor) < -0.10:
                        p_env = (1.0 - abs(ax_d) / 0.040) ** 1.80 * (1.0 - abs(lt_d) / 0.095)
                        palmar_crease = max(palmar_crease, p_env * 0.88)

            # Rich periungual capillary blush framing the cuticle & lateral nail folds
            peri_blush = 0.0
            cuticle_crease = 0.0
            for h, b_dir, dor, seg_len in nail_fold_frames:
                rel = p3 - h
                along = rel.dot(b_dir) / seg_len
                if 0.16 <= along <= 1.06 and n3.dot(dor) > 0.05:
                    perp_d = (rel - b_dir * (along * seg_len)).length
                    if perp_d < seg_len * 0.68:
                        peri_blush = max(peri_blush, max(0.0, 1.0 - abs(along - 0.52) / 0.46) * 0.92)
                        if 0.28 <= along <= 0.42 and n3.dot(dor) > 0.42:
                            cuticle_crease = max(cuticle_crease, math.sin(((along - 0.28) / 0.14) * math.pi) * 0.42)

            # Subtle anatomical palm flexion lines (heart / head / thenar life-line arcs)
            rel_palm = p3 - palm_c
            d_palm = rel_palm.length
            if d_palm < 0.62 and is_dorsal < 0.42:
                c1 = math.exp(-(((rel_palm.y - 0.13 + 0.18 * rel_palm.x) / 0.020) ** 2)) * max(0.0, 1.0 - abs(rel_palm.x) / 0.44)
                c2 = math.exp(-(((rel_palm.y + 0.02 - 0.22 * rel_palm.x) / 0.022) ** 2)) * max(0.0, 1.0 - abs(rel_palm.x) / 0.42)
                r_th = math.hypot(rel_palm.x - 0.28, rel_palm.y + 0.18)
                c3 = math.exp(-(((r_th - 0.29) / 0.022) ** 2))
                palmar_crease = max(palmar_crease, min(0.82, (c1 + c2 + c3) * (1.0 - is_dorsal * 2.1) * 0.72))
            palmar_crease = max(palmar_crease, cuticle_crease)

            palm_pad_blush = (1.0 - is_dorsal) * (0.40 + 0.28 * max(0.0, 1.0 - d_palm / 0.68))
            wrist_fade = max(0.0, min(1.0, ((p3 - wrist_p).length - 0.08) / 0.48))
            raw_blush = (tip_blush * 0.95 + knk_blush * 0.72 + peri_blush * 0.78 + palm_pad_blush * 0.88) * (0.42 + 0.58 * wrist_fade)
            blush = max(0.0, min(1.0, raw_blush - shaft_blanch * 0.22))

            # Subtle subdermal cool venous undertone on thin dorsal metacarpal skin
            back_center = wrist_p.lerp(joints.get("finger3-1.R", palm_c), 0.58)
            venous = max(0.0, 1.0 - (p3 - back_center).length / 0.55) * is_dorsal * (1.0 - knk_blush * 0.65) + shaft_blanch * 0.18

            mottle_b = float(np.clip(0.5 + 0.5 * blood_mottle_v[vi], 0.0, 1.0))
            mottle_m = float(np.clip(0.5 + 0.5 * melanin_mottle_v[vi], 0.0, 1.0))

            vcol_zone.data[li].color = (blush, min(1.0, venous), is_dorsal, 1.0)
            vcol_fold.data[li].color = (min(1.0, dorsal_wrinkle), min(1.0, palmar_crease), mottle_b, 1.0)
            vcol_sss.data[li].color = (float(vert_trans[vi]), blush, mottle_m, 1.0)
            vcol_occ.data[li].color = (1.0, float(cap_relief_v[vi]), 1.0, 1.0)

    def _bake_cycles_emit(attr_name: str, size: int, margin: int = 16) -> np.ndarray:
        scene = bpy.context.scene
        prev_engine = scene.render.engine
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 1
        scene.cycles.use_denoising = False
        mesh.uv_layers["UVMap"].active = True
        mesh.uv_layers["UVMap"].active_render = True

        img = bpy.data.images.new("Temp_Cycles_Bake", width=size, height=size, alpha=False)
        img.colorspace_settings.name = "Non-Color"
        mat_b = bpy.data.materials.new("Temp_Cycles_Bake_Mat")
        mat_b.use_nodes = True
        ns = mat_b.node_tree.nodes
        ls = mat_b.node_tree.links
        ns.clear()
        out_n = ns.new("ShaderNodeOutputMaterial")
        emit_n = ns.new("ShaderNodeEmission")
        attr_n = ns.new("ShaderNodeAttribute")
        attr_n.attribute_name = attr_name
        ls.new(attr_n.outputs["Color"], emit_n.inputs["Color"])
        ls.new(emit_n.outputs["Emission"], out_n.inputs["Surface"])

        tex_out = ns.new("ShaderNodeTexImage")
        tex_out.image = img
        ns.active = tex_out

        prev_mats = list(obj.data.materials)
        obj.data.materials.clear()
        obj.data.materials.append(mat_b)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.bake(type="EMIT", margin=margin, use_clear=True)

        mpx = np.array(img.pixels[:], dtype=np.float32).reshape((size, size, 4))
        out = np.flipud(mpx[:, :, :3]).copy()
        obj.data.materials.clear()
        for pm in prev_mats:
            obj.data.materials.append(pm)
        bpy.data.materials.remove(mat_b)
        bpy.data.images.remove(img)
        scene.render.engine = prev_engine
        return out

    zone_1024 = _bake_cycles_emit("AnatZone", size=detail_size, margin=10)
    fold_1024 = _bake_cycles_emit("AnatFold", size=detail_size, margin=10)
    sss_1024 = _bake_cycles_emit("AnatSss", size=detail_size, margin=10)
    occ_1024 = _bake_cycles_emit("AnatOcc", size=detail_size, margin=3)

    # Gently lift Cycles self-shadowing on the smooth forearm cut endcap so its bevel never shows a grey ring
    cap_fade_det = np.clip(occ_1024[:, :, 1], 0.0, 1.0)
    ao_detail = ao_detail * (0.35 + 0.65 * cap_fade_det) + 0.95 * (1.0 - (0.35 + 0.65 * cap_fade_det))

    for attr_n in ("AnatZone", "AnatFold", "AnatSss", "AnatOcc"):
        if attr_n in mesh.color_attributes:
            mesh.color_attributes.remove(mesh.color_attributes[attr_n])
    nails_obj.hide_render = False

    def _upsample_2x(arr: np.ndarray, target_n: int) -> np.ndarray:
        src_n = arr.shape[0]
        if src_n == target_n:
            return arr
        idx = np.linspace(0, src_n - 1, target_n)
        i0 = np.floor(idx).astype(np.int32)
        i1 = np.minimum(i0 + 1, src_n - 1)
        f = (idx - i0).astype(np.float32)
        if arr.ndim == 2:
            h = arr[i0, :] * (1.0 - f[:, None]) + arr[i1, :] * f[:, None]
            return h[:, i0] * (1.0 - f[None, :]) + h[:, i1] * f[None, :]
        h = arr[i0, :, :] * (1.0 - f[:, None, None]) + arr[i1, :, :] * f[:, None, None]
        return h[:, i0, :] * (1.0 - f[None, :, None]) + h[:, i1, :] * f[None, :, None]

    # High-resolution 2048x2048 fields for silky, crisp close-up Albedo
    ao_alb = _upsample_2x(ao_detail, albedo_size)
    zone_alb = _upsample_2x(zone_1024, albedo_size)
    fold_alb = _upsample_2x(fold_1024, albedo_size)
    sss_alb = _upsample_2x(sss_1024, albedo_size)
    occ_alb = np.clip(_upsample_2x(occ_1024[:, :, 0], albedo_size), 0.0, 1.0)

    blush_alb = np.clip(zone_alb[:, :, 0], 0.0, 1.0)
    venous_alb = np.clip(zone_alb[:, :, 1], 0.0, 1.0)
    dorsal_alb = np.clip(zone_alb[:, :, 2], 0.0, 1.0)
    knuckle_alb = np.clip(fold_alb[:, :, 0], 0.0, 1.0)
    palm_crease_alb = np.clip(fold_alb[:, :, 1], 0.0, 1.0)
    blood_mottle_alb = (np.clip(fold_alb[:, :, 2], 0.0, 1.0) - 0.5) * 2.0
    trans_alb = np.clip(sss_alb[:, :, 0], 0.0, 1.0)
    melanin_mottle_alb = (np.clip(sss_alb[:, :, 2], 0.0, 1.0) - 0.5) * 2.0

    # Fine pore-scale translucency micro-variation (ultra-gentle, keeps skin porcelain-smooth!)
    _, sulci_alb = _voronoi_epidermal_micro_relief(albedo_size, cells_n=340, seed=42)

    # Calibrated warm living human skin Albedo (sRGB) — rich golden-peach melanin gradient
    # counteracts cool studio IBL reflections so skin NEVER looks greyish-pink silicone!
    dorsal_base = np.array([0.804, 0.588, 0.456], dtype=np.float32)
    palmar_base = np.array([0.834, 0.614, 0.502], dtype=np.float32)
    base_rgb = (
        dorsal_base[None, None, :] * dorsal_alb[:, :, None]
        + palmar_base[None, None, :] * (1.0 - dorsal_alb[:, :, None])
    )

    crevice = 1.0 - ao_alb
    fold_total_alb = np.clip(knuckle_alb * 0.48 + palm_crease_alb * 0.70, 0.0, 1.0)

    # Rich subdermal chromophore contrast (vivid rosy fingertips/knuckles/nail-folds + natural 3D capillary mottling)
    skin_r = (
        base_rgb[:, :, 0] * (1.0 - 0.050 * crevice)
        + 0.074 * blush_alb
        + 0.018 * trans_alb
        - 0.010 * venous_alb
        + 0.024 * blood_mottle_alb
        - 0.014 * melanin_mottle_alb
        - 0.024 * fold_total_alb
        - 0.006 * sulci_alb
    )
    skin_g = (
        base_rgb[:, :, 1] * (1.0 - 0.155 * crevice)
        - 0.046 * blush_alb
        - 0.010 * trans_alb
        + 0.004 * venous_alb
        + 0.008 * blood_mottle_alb
        - 0.015 * melanin_mottle_alb
        - 0.052 * fold_total_alb
        - 0.010 * sulci_alb
    )
    skin_b = (
        base_rgb[:, :, 2] * (1.0 - 0.205 * crevice)
        - 0.058 * blush_alb
        - 0.012 * trans_alb
        + 0.018 * venous_alb
        + 0.004 * blood_mottle_alb
        - 0.016 * melanin_mottle_alb
        - 0.060 * fold_total_alb
        - 0.012 * sulci_alb
    )

    # Clean margin fill outside UV islands for crisp mipmapping & compact WebP compression
    skin_rgb = np.clip(np.stack([skin_r, skin_g, skin_b], axis=-1), 0.0, 1.0)
    skin_rgb = skin_rgb * occ_alb[:, :, None] + dorsal_base[None, None, :] * (1.0 - occ_alb[:, :, None])
    albedo_u8 = (skin_rgb * 255.0).astype(np.uint8)

    # 3) ORM (1024x1024 Linear): R = Raytraced AO, G = Silky Sebum Micro-Roughness, B = 0
    occ_det = np.clip(occ_1024[:, :, 0], 0.0, 1.0)
    blush_det = np.clip(zone_1024[:, :, 0], 0.0, 1.0)
    dorsal_det = np.clip(zone_1024[:, :, 2], 0.0, 1.0)
    knuckle_det = np.clip(fold_1024[:, :, 0], 0.0, 1.0)
    palm_det = np.clip(fold_1024[:, :, 1], 0.0, 1.0)
    fold_det = np.clip(knuckle_det * 0.45 + palm_det * 0.65, 0.0, 1.0)

    h_micro, sulci_det = _voronoi_epidermal_micro_relief(detail_size, cells_n=280, seed=42)
    h_fine, sulci_fine = _voronoi_epidermal_micro_relief(detail_size, cells_n=460, seed=108)
    sulci_mix = np.clip(0.55 * sulci_det + 0.45 * sulci_fine, 0.0, 1.0)

    # Supple young skin roughness: ~0.38-0.44 across silky skin plateaus, ~0.56 inside fine sulci/creases
    base_rough = 0.40 + 0.04 * dorsal_det - 0.03 * blush_det
    rough_map = np.clip(base_rough + 0.10 * sulci_mix + 0.12 * fold_det, 0.35, 0.65)
    ao_clean = ao_detail * occ_det + (1.0 - occ_det)
    rough_clean = rough_map * occ_det + 0.44 * (1.0 - occ_det)
    orm_u8 = (np.stack([ao_clean, rough_clean, np.zeros_like(rough_clean)], axis=-1) * 255.0).astype(np.uint8)

    # 4) TANGENT-SPACE NORMAL MAP (1024x1024 Linear, OpenGL +Y):
    #    Compute spatial gradient BEFORE multiplying by `occ_det` so UV island boundaries NEVER
    #    suffer a step-function normal cliff, and fade micro-relief smoothly to 0 across the forearm cut!
    epidermal_relief = (0.55 * h_micro + 0.45 * h_fine) * (0.68 + 0.32 * dorsal_det) * cap_fade_det
    raw_height_field = (
        epidermal_relief * 0.21
        - knuckle_det * 0.34
        - palm_det * 0.42
    )
    gy, gx = np.gradient(raw_height_field)
    strength = 0.46
    nx = -gx * strength * occ_det
    ny = gy * strength * occ_det
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm_rgb = np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)
    normal_u8 = (np.clip(nrm_rgb, 0.0, 1.0) * 255.0).astype(np.uint8)

    # 5) SUBSURFACE TRANSLUCENCY & PERFUSION MAP (512x512, exported cleanly via KHR_materials_sheen):
    #    R = Raytraced tissue translucency, G = Hemoglobin capillary perfusion, B = Dorsal/Palmar wrap
    sss_512 = _upsample_2x(sss_1024, sss_size)
    occ_512 = np.clip(_upsample_2x(occ_det, sss_size), 0.0, 1.0)
    trans_512 = np.clip(sss_512[:, :, 0], 0.08, 0.96) * occ_512 + 0.25 * (1.0 - occ_512)
    perf_512 = np.clip(sss_512[:, :, 1], 0.0, 1.0) * occ_512 + 0.35 * (1.0 - occ_512)
    wrap_512 = np.clip(0.55 + 0.35 * trans_512, 0.35, 0.95)
    sss_u8 = (np.stack([trans_512, perf_512, wrap_512], axis=-1) * 255.0).astype(np.uint8)

    albedo_path = OUT_DIR / "right-hand-skin-albedo.png"
    orm_path = OUT_DIR / "right-hand-skin-orm.png"
    normal_path = OUT_DIR / "right-hand-skin-normal.png"
    sss_path = OUT_DIR / "right-hand-skin-sss.png"
    write_png_rgb_np(albedo_path, albedo_u8)
    write_png_rgb_np(orm_path, orm_u8)
    write_png_rgb_np(normal_path, normal_u8)
    write_png_rgb_np(sss_path, sss_u8)
    return albedo_path, orm_path, normal_path, sss_path


def bake_anatomical_nail_textures(tex_size: int = 512) -> tuple[Path, Path, Path]:
    """Generate dedicated 512x512 translucent keratin fingernail PBR textures mapped to
    normalized nail-plate UV (u = 0..1 across width, v = 0..1 from cuticle root to distal free edge):
      1. Healthy rosy-coral vascular nail bed (richer & rosier than surrounding finger skin, NEVER chalky white!)
      2. Delicate, small translucent half-moon lunula emerging softly at proximal root
      3. Deep rose onychocorneal seal band just behind the smile line
      4. Warm translucent natural-ivory keratin free edge (subtle trimmed tip)
      5. Ultra-fine longitudinal keratin silk micro-ridges"""
    u = np.linspace(0.0, 1.0, tex_size, dtype=np.float32)
    v = np.linspace(1.0, 0.0, tex_size, dtype=np.float32)  # row 0 = top (v=1 distal tip), row H-1 = bottom (v=0 root)
    uu, vv = np.meshgrid(u, v)
    lat = (uu - 0.5) * 2.0  # -1..+1 across nail width

    rng = np.random.default_rng(314)
    ridge_freq1 = np.sin(uu * math.tau * 42.0 + rng.uniform(0, math.tau)) * 0.45
    ridge_freq2 = np.sin(uu * math.tau * 88.0 + 1.3) * 0.25
    col_noise = rng.standard_normal(tex_size).astype(np.float32)
    col_smooth = np.convolve(np.pad(col_noise, 2, mode="edge"), np.array([0.1, 0.25, 0.3, 0.25, 0.1], dtype=np.float32), mode="valid")
    keratin_striation = (ridge_freq1 + ridge_freq2 + col_smooth[None, :] * 0.20).astype(np.float32)

    # 1) Rich rosy-coral vascular nail bed (warm & translucent even in back/rim lighting, NEVER pale/chalky!)
    lat_abs = np.abs(lat)
    center_warmth = np.clip(1.0 - lat_abs ** 1.65, 0.0, 1.0)
    bed_r = 0.804 + 0.026 * center_warmth + 0.005 * keratin_striation
    bed_g = 0.512 + 0.028 * center_warmth + 0.004 * keratin_striation
    bed_b = 0.474 + 0.026 * center_warmth + 0.004 * keratin_striation

    # 2) Subtle, soft half-moon Lunula emerging gently from cuticle base (delicate 28% blend!)
    lunula_arc = 0.095 + 0.052 * np.clip(1.0 - lat * lat * 1.65, 0.0, 1.0)
    lunula_mask = np.clip((lunula_arc - vv) / 0.065, 0.0, 1.0)
    lunula_mask = lunula_mask * lunula_mask * (3.0 - 2.0 * lunula_mask)

    lun_r, lun_g, lun_b = 0.842, 0.675, 0.632
    col_r = bed_r * (1.0 - lunula_mask * 0.30) + lun_r * (lunula_mask * 0.30)
    col_g = bed_g * (1.0 - lunula_mask * 0.30) + lun_g * (lunula_mask * 0.30)
    col_b = bed_b * (1.0 - lunula_mask * 0.30) + lun_b * (lunula_mask * 0.30)

    # 3) Natural short trimmed distal smile line: narrow translucent warm-beige keratin rim
    #    (NO wide stark-white French-manicure band!)
    smile_v = 0.932 - 0.115 * (lat * lat)
    band_dist = (vv - (smile_v - 0.026)) / 0.024
    onycho_band = np.exp(-(band_dist * band_dist) * 2.0).astype(np.float32)
    col_r = col_r - 0.018 * onycho_band
    col_g = col_g - 0.052 * onycho_band
    col_b = col_b - 0.050 * onycho_band

    free_edge_mask = np.clip((vv - smile_v) / 0.026, 0.0, 1.0)
    free_edge_mask = free_edge_mask * free_edge_mask * (3.0 - 2.0 * free_edge_mask)
    # Warm semi-translucent natural keratin tip (soft amber-ivory, close in value to nail bed, NEVER bright white!)
    tip_r = 0.818 + 0.008 * keratin_striation
    tip_g = 0.688 + 0.007 * keratin_striation
    tip_b = 0.592 + 0.007 * keratin_striation
    col_r = col_r * (1.0 - free_edge_mask * 0.68) + tip_r * (free_edge_mask * 0.68)
    col_g = col_g * (1.0 - free_edge_mask * 0.68) + tip_g * (free_edge_mask * 0.68)
    col_b = col_b * (1.0 - free_edge_mask * 0.68) + tip_b * (free_edge_mask * 0.68)

    # 4) Proximal cuticle pocket & lateral paronychial groove contact shading
    cuticle_ao = np.clip(vv / 0.095, 0.56, 1.0)
    lateral_ao = np.clip((1.04 - lat_abs) / 0.16, 0.66, 1.0)
    nail_ao = np.clip(cuticle_ao * lateral_ao, 0.52, 1.0)

    col_r *= 0.84 + 0.16 * nail_ao
    col_g *= 0.76 + 0.24 * nail_ao
    col_b *= 0.74 + 0.26 * nail_ao

    albedo_u8 = (np.clip(np.stack([col_r, col_g, col_b], axis=-1), 0.0, 1.0) * 255.0).astype(np.uint8)

    # ORM: R = Nail Fold AO, G = Glossy Natural Keratin Roughness (0.19 plate, 0.40 near cuticle), B = 0
    cuticle_matte = np.clip((0.09 - vv) / 0.09, 0.0, 1.0)
    rough = np.clip(0.19 + 0.012 * keratin_striation + 0.20 * cuticle_matte + 0.05 * free_edge_mask, 0.16, 0.46)
    orm_u8 = (np.stack([nail_ao, rough, np.zeros_like(rough)], axis=-1) * 255.0).astype(np.uint8)

    # Tangent Normal: ultra-fine longitudinal keratin silk ridges
    height = keratin_striation * 0.045 * (1.0 - 0.5 * cuticle_matte)
    gy, gx = np.gradient(height)
    nx = -gx * 0.65
    ny = gy * 0.65
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm_rgb = np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)
    normal_u8 = (np.clip(nrm_rgb, 0.0, 1.0) * 255.0).astype(np.uint8)

    albedo_p = OUT_DIR / "right-hand-nail-albedo.png"
    orm_p = OUT_DIR / "right-hand-nail-orm.png"
    normal_p = OUT_DIR / "right-hand-nail-normal.png"
    write_png_rgb_np(albedo_p, albedo_u8)
    write_png_rgb_np(orm_p, orm_u8)
    write_png_rgb_np(normal_p, normal_u8)
    return albedo_p, orm_p, normal_p


def make_realistic_skin_material(
    name: str,
    albedo_path: Path,
    orm_path: Path,
    normal_path: Path,
    *,
    sss_path: Path | None = None,
    is_nail: bool = False,
) -> bpy.types.Material:
    """Assemble full PBR + glTF Sheen/Clearcoat skin or keratin-nail material from baked maps."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")

    tex_col = nodes.new("ShaderNodeTexImage")
    img_col = bpy.data.images.load(str(albedo_path))
    img_col.colorspace_settings.name = "sRGB"
    tex_col.image = img_col
    links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])

    tex_orm = nodes.new("ShaderNodeTexImage")
    img_orm = bpy.data.images.load(str(orm_path))
    img_orm.colorspace_settings.name = "Non-Color"
    tex_orm.image = img_orm
    sep = nodes.new("ShaderNodeSeparateColor")
    links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    gltf_out = nodes.new("ShaderNodeGroup")
    ao_grp = bpy.data.node_groups.get("glTF Material Output")
    if ao_grp is None:
        ao_grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        ao_grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    gltf_out.node_tree = ao_grp
    links.new(sep.outputs["Red"], gltf_out.inputs["Occlusion"])

    tex_nrm = nodes.new("ShaderNodeTexImage")
    img_nrm = bpy.data.images.load(str(normal_path))
    img_nrm.colorspace_settings.name = "Non-Color"
    tex_nrm.image = img_nrm
    nrm_node = nodes.new("ShaderNodeNormalMap")
    nrm_node.inputs["Strength"].default_value = 0.28 if is_nail else 0.55
    links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
    links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    if is_nail:
        if "IOR" in bsdf.inputs:
            bsdf.inputs["IOR"].default_value = 1.50
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.58
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.72
            bsdf.inputs["Coat Roughness"].default_value = 0.09
        if "Subsurface Weight" in bsdf.inputs:
            bsdf.inputs["Subsurface Weight"].default_value = 0.28
    else:
        if "IOR" in bsdf.inputs:
            bsdf.inputs["IOR"].default_value = 1.41
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.46
        if "Sheen Weight" in bsdf.inputs:
            bsdf.inputs["Sheen Weight"].default_value = 0.24
        if "Sheen Roughness" in bsdf.inputs:
            bsdf.inputs["Sheen Roughness"].default_value = 0.58
        if "Sheen Tint" in bsdf.inputs:
            if sss_path is not None and sss_path.exists():
                tex_sss = nodes.new("ShaderNodeTexImage")
                img_sss = bpy.data.images.load(str(sss_path))
                img_sss.colorspace_settings.name = "sRGB"
                tex_sss.image = img_sss
                links.new(tex_sss.outputs["Color"], bsdf.inputs["Sheen Tint"])
            else:
                bsdf.inputs["Sheen Tint"].default_value = (1.0, 0.86, 0.78, 1.0)
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.07
            bsdf.inputs["Coat Roughness"].default_value = 0.38
    return mat


def _make_textured_pbr_material(
    name: str,
    albedo_path: Path,
    orm_path: Path | None = None,
    normal_path: Path | None = None,
    metallic: float = 0.0,
    roughness: float = 0.45,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.2,
    normal_strength: float = 0.45,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        return mat

    tex_alb = nodes.new("ShaderNodeTexImage")
    img_alb = bpy.data.images.load(str(albedo_path))
    img_alb.colorspace_settings.name = "sRGB"
    tex_alb.image = img_alb
    links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    if orm_path is not None and orm_path.exists():
        tex_orm = nodes.new("ShaderNodeTexImage")
        img_orm = bpy.data.images.load(str(orm_path))
        img_orm.colorspace_settings.name = "Non-Color"
        tex_orm.image = img_orm
        sep = nodes.new("ShaderNodeSeparateColor")
        links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
        links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness

    if normal_path is not None and normal_path.exists():
        tex_nrm = nodes.new("ShaderNodeTexImage")
        img_nrm = bpy.data.images.load(str(normal_path))
        img_nrm.colorspace_settings.name = "Non-Color"
        tex_nrm.image = img_nrm
        nrm_node = nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = normal_strength
        links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
        links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    return mat


def bake_apparatus_procedural_textures() -> dict[str, Path]:
    """Generate crisp, deterministic 512x512 procedural PBR maps for the solenoid
    phenolic bobbin, lathe-turned soft-iron core, and precision compass dial."""
    paths: dict[str, Path] = {}
    tex_size = 512
    rng = np.random.default_rng(20261225)

    # 1. Phenolic kraft/bakelite bobbin (warm amber-brown fibrous spiral grain + satin ORM)
    y_grid, x_grid = np.mgrid[0:tex_size, 0:tex_size].astype(np.float32) / float(tex_size)
    spiral = np.sin((x_grid * 6.0 + y_grid * 42.0) * math.tau) * 0.5 + 0.5
    fine_fiber = np.sin((x_grid * 18.0 + y_grid * 130.0) * math.tau + rng.normal(0, 0.25, (tex_size, tex_size))) * 0.5 + 0.5
    grain = rng.normal(0.0, 1.0, (tex_size, tex_size)).astype(np.float32)
    # Smooth grain slightly with a 3x3 box filter
    grain_s = (
        grain
        + np.roll(grain, 1, axis=0)
        + np.roll(grain, -1, axis=0)
        + np.roll(grain, 1, axis=1)
        + np.roll(grain, -1, axis=1)
    ) / 5.0

    b_base_r = np.clip(0.68 + 0.045 * (spiral - 0.5) + 0.028 * (fine_fiber - 0.5) + 0.022 * grain_s, 0.42, 0.84)
    b_base_g = np.clip(0.49 + 0.036 * (spiral - 0.5) + 0.022 * (fine_fiber - 0.5) + 0.018 * grain_s, 0.30, 0.66)
    b_base_b = np.clip(0.28 + 0.024 * (spiral - 0.5) + 0.014 * (fine_fiber - 0.5) + 0.012 * grain_s, 0.16, 0.44)
    bobbin_alb = np.stack([b_base_r, b_base_g, b_base_b], axis=-1)
    bobbin_alb_path = OUT_DIR / "_tex_bobbin_albedo.png"
    write_png_rgb_np(bobbin_alb_path, np.clip(bobbin_alb * 255.0, 0, 255).astype(np.uint8))

    b_ao = np.clip(0.92 + 0.06 * (spiral - 0.5), 0.78, 1.0)
    b_rough = np.clip(0.46 - 0.05 * (spiral - 0.5) + 0.04 * grain_s, 0.34, 0.62)
    b_metal = np.zeros_like(b_rough)
    bobbin_orm = np.stack([b_ao, b_rough, b_metal], axis=-1)
    bobbin_orm_path = OUT_DIR / "_tex_bobbin_orm.png"
    write_png_rgb_np(bobbin_orm_path, np.clip(bobbin_orm * 255.0, 0, 255).astype(np.uint8))

    paths["bobbin_albedo"] = bobbin_alb_path
    paths["bobbin_orm"] = bobbin_orm_path

    # 2. Lathe-turned soft-iron core (anisotropic circumferential machining marks + subtle steel patina)
    lathe_rings = np.sin(x_grid * 96.0 * math.tau) * 0.5 + 0.5
    lathe_micro = np.sin(x_grid * 240.0 * math.tau + 0.7) * 0.5 + 0.5
    row_var = rng.normal(0.0, 0.035, (1, tex_size)).astype(np.float32)
    iron_mod = 0.035 * (lathe_rings - 0.5) + 0.022 * (lathe_micro - 0.5) + row_var + 0.012 * grain_s
    i_r = np.clip(0.32 + iron_mod, 0.20, 0.46)
    i_g = np.clip(0.35 + iron_mod, 0.22, 0.49)
    i_b = np.clip(0.40 + iron_mod, 0.26, 0.54)
    iron_alb = np.stack([i_r, i_g, i_b], axis=-1)
    iron_alb_path = OUT_DIR / "_tex_iron_albedo.png"
    write_png_rgb_np(iron_alb_path, np.clip(iron_alb * 255.0, 0, 255).astype(np.uint8))

    i_ao = np.clip(0.94 + 0.05 * (lathe_rings - 0.5), 0.80, 1.0)
    i_rough = np.clip(0.34 - 0.06 * (lathe_rings - 0.5) + 0.03 * grain_s, 0.22, 0.48)
    i_metal = np.full_like(i_rough, 0.86)
    iron_orm = np.stack([i_ao, i_rough, i_metal], axis=-1)
    iron_orm_path = OUT_DIR / "_tex_iron_orm.png"
    write_png_rgb_np(iron_orm_path, np.clip(iron_orm * 255.0, 0, 255).astype(np.uint8))

    paths["iron_albedo"] = iron_alb_path
    paths["iron_orm"] = iron_orm_path

    # 3. Precision lab compass dial (deep navy-slate enamel dial with crisp ivory degree ticks & crosshairs)
    cx = (x_grid - 0.5) * 2.0
    cy = (y_grid - 0.5) * 2.0
    rad = np.sqrt(cx * cx + cy * cy)
    ang = np.arctan2(cy, cx)  # [-pi, pi]
    ang_deg = (np.degrees(ang) + 360.0) % 360.0

    # Radial satin slate-ivory instrument dial
    dial = np.zeros((tex_size, tex_size, 3), dtype=np.float32)
    bg_grad = np.clip(1.0 - rad * 0.22, 0.72, 1.0)
    dial[:, :, 0] = 0.095 * bg_grad
    dial[:, :, 1] = 0.145 * bg_grad
    dial[:, :, 2] = 0.225 * bg_grad

    # Outer brass-gold bezel inner track & crisp silver concentric rings
    ring_outer = np.abs(rad - 0.90) < 0.016
    ring_inner = np.abs(rad - 0.64) < 0.008
    ring_center = np.abs(rad - 0.16) < 0.007
    dial[ring_outer] = (0.86, 0.76, 0.50)
    dial[ring_inner] = (0.62, 0.72, 0.84)
    dial[ring_center] = (0.55, 0.65, 0.78)

    # Fine 5-degree, 15-degree & 45-degree radial tick marks
    d5 = np.minimum(ang_deg % 5.0, 5.0 - (ang_deg % 5.0))
    d15 = np.minimum(ang_deg % 15.0, 15.0 - (ang_deg % 15.0))
    d45 = np.minimum(ang_deg % 45.0, 45.0 - (ang_deg % 45.0))
    d90 = np.minimum(ang_deg % 90.0, 90.0 - (ang_deg % 90.0))

    tick_minor = (rad >= 0.78) & (rad <= 0.88) & (d5 < 0.55)
    tick_mid = (rad >= 0.72) & (rad <= 0.88) & (d15 < 0.80)
    tick_major = (rad >= 0.65) & (rad <= 0.88) & (d45 < 1.10)
    tick_card = (rad >= 0.56) & (rad <= 0.88) & (d90 < 1.60)
    crosshair = ((np.abs(cx) < 0.007) | (np.abs(cy) < 0.007)) & (rad >= 0.16) & (rad <= 0.54)

    dial[tick_minor] = (0.64, 0.74, 0.86)
    dial[tick_mid] = (0.84, 0.89, 0.95)
    dial[tick_major] = (0.95, 0.96, 0.98)
    dial[tick_card] = (0.98, 0.84, 0.42)
    dial[crosshair] = (0.38, 0.48, 0.62)

    # Keep the stationary compass dial strictly polarity-neutral (no fixed red/blue markers):
    # the experiment idealizes away Earth's field, so fixed red/blue marks on the dial would
    # visually clash with the rotating red-N / blue-S magnetic needle when polarity flips.
    dial_path = OUT_DIR / "_tex_compass_dial.png"
    write_png_rgb_np(dial_path, np.clip(dial * 255.0, 0, 255).astype(np.uint8))
    paths["compass_dial"] = dial_path
    return paths


def make_plaque_material(name: str, image_path: Path) -> bpy.types.Material:
    if not image_path.exists():
        raise FileNotFoundError(f"Missing attribution plaque texture: {image_path}")
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    tex = nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(str(image_path))
    img.colorspace_settings.name = "sRGB"
    tex.image = img
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 0.22
    bsdf.inputs["Roughness"].default_value = 0.36
    return mat


def build_lofted_tube_bmesh(
    centers_three: list[tuple[float, float, float]],
    radii_ab: list[tuple[float, float]],
    radial_segs: int = 12,
    cap_start: bool = True,
    cap_end: bool = True,
    up_hint: Vector | None = None,
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    pts = [to_blender(*p) for p in centers_three]
    n = len(pts)
    rings: list[list[bmesh.types.BMVert]] = []

    hint = up_hint if up_hint is not None else Vector((1.0, 0.0, 0.0))
    prev_nrm = None

    for i in range(n):
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()

        if prev_nrm is None:
            ref = hint
            if abs(tan.dot(ref)) > 0.92:
                ref = Vector((0.0, 0.0, 1.0))
            nrm = (ref - tan * ref.dot(tan)).normalized()
        else:
            nrm = prev_nrm - tan * prev_nrm.dot(tan)
            if nrm.length < 1e-6:
                nrm = Vector((1.0, 0.0, 0.0)).cross(tan).normalized()
            else:
                nrm.normalize()
        prev_nrm = nrm
        binrm = tan.cross(nrm).normalized()

        ra, rb = radii_ab[i]
        ring: list[bmesh.types.BMVert] = []
        for s in range(radial_segs):
            ang = (math.pi * 2.0) * (s / radial_segs)
            offset = nrm * (ra * math.cos(ang)) + binrm * (rb * math.sin(ang))
            ring.append(bm.verts.new(pts[i] + offset))
        rings.append(ring)

    for i in range(n - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for s in range(radial_segs):
            sn = (s + 1) % radial_segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if cap_start:
        c0 = bm.verts.new(pts[0])
        r0 = rings[0]
        for s in range(radial_segs):
            sn = (s + 1) % radial_segs
            bm.faces.new((c0, r0[sn], r0[s]))

    if cap_end:
        c1 = bm.verts.new(pts[-1])
        r1 = rings[-1]
        for s in range(radial_segs):
            sn = (s + 1) % radial_segs
            bm.faces.new((c1, r1[s], r1[sn]))

    return bm


def create_hollow_cylinder_x(
    name: str,
    half_len: float,
    outer_r: float,
    inner_r: float,
    bevel: float,
    material: bpy.types.Material,
    parent: bpy.types.Object,
    radial_segs: int = 56,
) -> bpy.types.Object:
    bm = bmesh.new()
    b = min(bevel, (outer_r - inner_r) * 0.38)
    profile = [
        (-half_len, outer_r - b),
        (-half_len + b, outer_r),
        (half_len - b, outer_r),
        (half_len, outer_r - b),
        (half_len, inner_r + b),
        (half_len - b, inner_r),
        (-half_len + b, inner_r),
        (-half_len, inner_r + b),
    ]
    rings = [
        [
            bm.verts.new(to_blender(px, pr * math.sin(math.tau * s / radial_segs), pr * math.cos(math.tau * s / radial_segs)))
            for s in range(radial_segs)
        ]
        for px, pr in profile
    ]
    np = len(profile)
    for i in range(np):
        inext = (i + 1) % np
        for s in range(radial_segs):
            sn = (s + 1) % radial_segs
            bm.faces.new((rings[i][s], rings[inext][s], rings[inext][sn], rings[i][sn]))
    return link_mesh_object(name, bm, [material], parent, smooth_angle=32.0)


def create_solid_cylinder_x(
    name: str,
    half_len: float,
    radius: float,
    bevel: float,
    material: bpy.types.Material,
    parent: bpy.types.Object,
    radial_segs: int = 56,
) -> bpy.types.Object:
    bm = bmesh.new()
    b = bevel
    profile = [
        (-half_len, radius - b),
        (-half_len + b, radius),
        (half_len - b, radius),
        (half_len, radius - b),
    ]
    rings = [
        [
            bm.verts.new(to_blender(px, pr * math.sin(math.tau * s / radial_segs), pr * math.cos(math.tau * s / radial_segs)))
            for s in range(radial_segs)
        ]
        for px, pr in profile
    ]
    for i in range(len(profile) - 1):
        for s in range(radial_segs):
            sn = (s + 1) % radial_segs
            bm.faces.new((rings[i][s], rings[i + 1][s], rings[i + 1][sn], rings[i][sn]))
    c_left = bm.verts.new(to_blender(-half_len, 0.0, 0.0))
    c_right = bm.verts.new(to_blender(half_len, 0.0, 0.0))
    for s in range(radial_segs):
        sn = (s + 1) % radial_segs
        bm.faces.new((c_left, rings[0][sn], rings[0][s]))
        bm.faces.new((c_right, rings[-1][s], rings[-1][sn]))
    return link_mesh_object(name, bm, [material], parent, smooth_angle=30.0)


def build_solenoid_bobbin(
    root: bpy.types.Object,
    mat_bobbin: bpy.types.Material,
    mat_bakelite: bpy.types.Material,
    mat_brass: bpy.types.Material,
    mat_plaque: bpy.types.Material,
) -> bpy.types.Object:
    bobbin_group = make_empty("SolenoidBobbin_Assembly", root)
    # Main phenolic winding tube (keeps exact outer_r=CORE_RADIUS so copper turns seat flush)
    create_hollow_cylinder_x(
        "Bobbin_Tube_Body",
        half_len=CORE_HALF_LEN,
        outer_r=CORE_RADIUS,
        inner_r=BOBBIN_INNER_RADIUS,
        bevel=0.014,
        material=mat_bobbin,
        parent=bobbin_group,
        radial_segs=64,
    )

    # Dark bakelite inner bore sleeve for realistic wall thickness & recessed end shadow
    create_hollow_cylinder_x(
        "Bobbin_Inner_Liner",
        half_len=CORE_HALF_LEN - 0.018,
        outer_r=BOBBIN_INNER_RADIUS + 0.002,
        inner_r=BOBBIN_INNER_RADIUS - 0.004,
        bevel=0.004,
        material=mat_bakelite,
        parent=bobbin_group,
        radial_segs=48,
    )

    # Machined stepped bakelite end flanges + dual-groove brass reinforcing collars
    # Positioned safely outside the coil winding span (COIL_HALF_LEN = 0.92625)
    for side_name, sgn in (("Left", -1.0), ("Right", 1.0)):
        # Stepped phenolic/bakelite end collar flange (outer r = CORE_RADIUS + 0.044)
        x_flange = sgn * (CORE_HALF_LEN - 0.068)
        bm_fl = bmesh.new()
        r_in = CORE_RADIUS - 0.003
        r_mid = CORE_RADIUS + 0.028
        r_out = CORE_RADIUS + 0.046
        hw = 0.056
        segs = 64
        profile_fl = [
            (x_flange - hw, r_in),
            (x_flange - hw + 0.008, r_mid),
            (x_flange - hw + 0.020, r_mid),
            (x_flange - hw + 0.026, r_out),
            (x_flange + hw - 0.026, r_out),
            (x_flange + hw - 0.020, r_mid),
            (x_flange + hw - 0.008, r_mid),
            (x_flange + hw, r_in),
        ]
        rings_fl = [
            [
                bm_fl.verts.new(to_blender(px, pr * math.sin(math.tau * s / segs), pr * math.cos(math.tau * s / segs)))
                for s in range(segs)
            ]
            for px, pr in profile_fl
        ]
        for i in range(len(profile_fl)):
            inext = (i + 1) % len(profile_fl)
            for s in range(segs):
                sn = (s + 1) % segs
                bm_fl.faces.new((rings_fl[i][s], rings_fl[inext][s], rings_fl[inext][sn], rings_fl[i][sn]))
        link_mesh_object(f"Bobbin_EndFlange_{side_name}", bm_fl, [mat_bakelite], bobbin_group, smooth_angle=32.0)

        # Precision chamfered brass trim ring with center lathe groove
        x_center = sgn * (CORE_HALF_LEN - 0.068)
        bm = bmesh.new()
        half_w = 0.024
        r_b_in = CORE_RADIUS + 0.042
        r_b_out = CORE_RADIUS + 0.056
        r_b_grv = CORE_RADIUS + 0.048
        profile = [
            (x_center - half_w, r_b_in),
            (x_center - half_w + 0.004, r_b_out),
            (x_center - 0.005, r_b_out),
            (x_center - 0.002, r_b_grv),
            (x_center + 0.002, r_b_grv),
            (x_center + 0.005, r_b_out),
            (x_center + half_w - 0.004, r_b_out),
            (x_center + half_w, r_b_in),
        ]
        rings = [
            [
                bm.verts.new(to_blender(px, pr * math.sin(math.tau * s / segs), pr * math.cos(math.tau * s / segs)))
                for s in range(segs)
            ]
            for px, pr in profile
        ]
        for i in range(len(profile)):
            inext = (i + 1) % len(profile)
            for s in range(segs):
                sn = (s + 1) % segs
                bm.faces.new((rings[i][s], rings[inext][s], rings[inext][sn], rings[i][sn]))
        link_mesh_object(f"Bobbin_BrassRing_{side_name}", bm, [mat_brass], bobbin_group, smooth_angle=30.0)

        # Subtle inner brass accent ring flush against the inner step of the end flange
        x_lim = sgn * (CORE_HALF_LEN - 0.132)
        bm_lim = bmesh.new()
        profile_lim = [
            (x_lim - 0.010, CORE_RADIUS - 0.002),
            (x_lim - 0.006, CORE_RADIUS + 0.009),
            (x_lim + 0.006, CORE_RADIUS + 0.009),
            (x_lim + 0.010, CORE_RADIUS - 0.002),
        ]
        rings_lim = [
            [
                bm_lim.verts.new(to_blender(px, pr * math.sin(math.tau * s / segs), pr * math.cos(math.tau * s / segs)))
                for s in range(segs)
            ]
            for px, pr in profile_lim
        ]
        for i in range(len(profile_lim)):
            inext = (i + 1) % len(profile_lim)
            for s in range(segs):
                sn = (s + 1) % segs
                bm_lim.faces.new((rings_lim[i][s], rings_lim[inext][s], rings_lim[inext][sn], rings_lim[i][sn]))
        link_mesh_object(f"Bobbin_LimitRing_{side_name}", bm_lim, [mat_brass], bobbin_group, smooth_angle=30.0)

    bm_plaque = bmesh.new()
    plaque_w, plaque_h = 0.42, 0.112
    plaque_r = CORE_RADIUS + 0.004
    segs_x, segs_y = 8, 6
    grid: list[list[bmesh.types.BMVert]] = []
    x0 = CORE_HALF_LEN - 0.385
    for iy in range(segs_y + 1):
        v = iy / segs_y
        ang = (v - 0.5) * (plaque_h / plaque_r)
        row = [
            bm_plaque.verts.new(to_blender(x0 - plaque_w * 0.5 + (ix / segs_x) * plaque_w, plaque_r * math.sin(ang), plaque_r * math.cos(ang)))
            for ix in range(segs_x + 1)
        ]
        grid.append(row)
    uv_layer = bm_plaque.loops.layers.uv.new("UVMap")
    for iy in range(segs_y):
        for ix in range(segs_x):
            f = bm_plaque.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
            uvs = [
                (ix / segs_x, iy / segs_y),
                ((ix + 1) / segs_x, iy / segs_y),
                ((ix + 1) / segs_x, (iy + 1) / segs_y),
                (ix / segs_x, (iy + 1) / segs_y),
            ]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
    bmesh.ops.recalc_face_normals(bm_plaque, faces=bm_plaque.faces)
    mesh_p = bpy.data.meshes.new("Bobbin_Attribution_Plaque")
    bm_plaque.to_mesh(mesh_p)
    bm_plaque.free()
    for poly in mesh_p.polygons:
        poly.use_smooth = True
    plaque_obj = bpy.data.objects.new("Bobbin_Attribution_Plaque", mesh_p)
    bpy.context.scene.collection.objects.link(plaque_obj)
    plaque_obj.data.materials.append(mat_plaque)
    plaque_obj.parent = bobbin_group
    return bobbin_group


def build_iron_core(
    root: bpy.types.Object,
    mat_iron: bpy.types.Material,
    mat_steel: bpy.types.Material,
    mat_brass: bpy.types.Material,
) -> bpy.types.Object:
    iron_group = make_empty("IronCore_Assembly", root)
    half_len = CORE_HALF_LEN + 0.05
    r = IRON_CORE_RADIUS
    b = 0.036
    segs = 64

    # Machined cylindrical soft-iron body with subtle lathe relief grooves & recessed center-drilled ends
    bm = bmesh.new()
    gx = 1.08
    gw = 0.018
    gd = 0.010
    profile = [
        (-half_len + 0.016, 0.055),
        (-half_len, 0.072),
        (-half_len, r - b),
        (-half_len + b, r),
        (-gx - gw, r),
        (-gx - gw * 0.5, r - gd),
        (-gx + gw * 0.5, r - gd),
        (-gx + gw, r),
        (gx - gw, r),
        (gx - gw * 0.5, r - gd),
        (gx + gw * 0.5, r - gd),
        (gx + gw, r),
        (half_len - b, r),
        (half_len, r - b),
        (half_len, 0.072),
        (half_len - 0.016, 0.055),
    ]
    rings = [
        [
            bm.verts.new(to_blender(px, pr * math.sin(math.tau * s / segs), pr * math.cos(math.tau * s / segs)))
            for s in range(segs)
        ]
        for px, pr in profile
    ]
    for i in range(len(profile) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i + 1][s], rings[i + 1][sn], rings[i][sn]))
    c_left = bm.verts.new(to_blender(-half_len + 0.016, 0.0, 0.0))
    c_right = bm.verts.new(to_blender(half_len - 0.016, 0.0, 0.0))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((c_left, rings[0][sn], rings[0][s]))
        bm.faces.new((c_right, rings[-1][s], rings[-1][sn]))
    link_mesh_object("IronCore_Body", bm, [mat_iron], iron_group, smooth_angle=30.0)

    # Precision machined steel concentric end bezels & brass center cap rings
    for side_name, sgn in (("Left", -1.0), ("Right", 1.0)):
        x_pos = sgn * (half_len + 0.001)
        bm_t = bmesh.new()
        r_ring, segs_t, tube = IRON_CORE_RADIUS * 0.66, 48, 0.010
        verts_rings = []
        for i in range(segs_t):
            th = math.tau * i / segs_t
            ct, st = math.cos(th), math.sin(th)
            sub = []
            for j in range(12):
                ph = math.tau * j / 12
                rr = r_ring + tube * math.cos(ph)
                px = x_pos + tube * 0.65 * math.sin(ph) * sgn
                sub.append(bm_t.verts.new(to_blender(px, rr * st, rr * ct)))
            verts_rings.append(sub)
        for i in range(segs_t):
            inext = (i + 1) % segs_t
            for j in range(12):
                jnext = (j + 1) % 12
                bm_t.faces.new((verts_rings[i][j], verts_rings[inext][j], verts_rings[inext][jnext], verts_rings[i][jnext]))
        link_mesh_object(f"IronCore_EndTrim_{side_name}", bm_t, [mat_steel], iron_group, smooth_angle=50.0)

        # Inner brass accent collar around the lathe center bore
        bm_c = bmesh.new()
        r_c, tube_c = 0.092, 0.009
        vr_c = []
        for i in range(32):
            th = math.tau * i / 32
            ct, st = math.cos(th), math.sin(th)
            sub = []
            for j in range(10):
                ph = math.tau * j / 10
                rr = r_c + tube_c * math.cos(ph)
                px = x_pos + tube_c * 0.6 * math.sin(ph) * sgn
                sub.append(bm_c.verts.new(to_blender(px, rr * st, rr * ct)))
            vr_c.append(sub)
        for i in range(32):
            inext = (i + 1) % 32
            for j in range(10):
                jnext = (j + 1) % 10
                bm_c.faces.new((vr_c[i][j], vr_c[inext][j], vr_c[inext][jnext], vr_c[i][jnext]))
        link_mesh_object(f"IronCore_CenterRing_{side_name}", bm_c, [mat_brass], iron_group, smooth_angle=50.0)

    return iron_group


def build_arrow_head_mesh(
    name: str,
    tip_three: tuple[float, float, float],
    dir_three: tuple[float, float, float],
    normal_three: tuple[float, float, float],
    length: float,
    width: float,
    thickness: float,
    material: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    tip = Vector(tip_three)
    fwd = Vector(dir_three).normalized()
    nrm = Vector(normal_three).normalized()
    side = fwd.cross(nrm).normalized()
    nrm = side.cross(fwd).normalized()

    base_c = tip - fwd * length
    notch_c = tip - fwd * (length * 0.72)
    half_t = thickness * 0.5

    pts_2d = [
        tip,
        base_c + side * (width * 0.5),
        notch_c,
        base_c - side * (width * 0.5),
    ]
    bm = bmesh.new()
    top_v = [bm.verts.new(to_blender(*(p + nrm * half_t))) for p in pts_2d]
    bot_v = [bm.verts.new(to_blender(*(p - nrm * half_t))) for p in pts_2d]

    bm.faces.new((top_v[0], top_v[1], top_v[2]))
    bm.faces.new((top_v[0], top_v[2], top_v[3]))
    bm.faces.new((bot_v[0], bot_v[2], bot_v[1]))
    bm.faces.new((bot_v[0], bot_v[3], bot_v[2]))
    for i in range(4):
        inext = (i + 1) % 4
        bm.faces.new((top_v[i], bot_v[i], bot_v[inext], top_v[inext]))

    return link_mesh_object(name, bm, [material], parent, smooth_angle=25.0)


def sculpt_nail_bed_pockets_and_tendons_on_base_mesh(
    hand_mesh_obj: bpy.types.Object,
    bones,
    e_palm: Vector,
    e_thumb: Vector,
) -> tuple[dict[int, str], dict[int, Vector]]:
    """Sculpt realistic recessed nail-bed pockets, overhanging cuticle/paronychial skin folds,
    and subtle dorsal extensor tendon anatomy on the unposed MakeHuman quad base mesh:
      - Locates the exact 4-column native MakeHuman fingernail midline on ALL 5 fingers
        (including the rotated thumb!) via symmetric paronychial dihedral groove matching
      - Recesses interior nail-bed vertices (-1.7% bone len) and gently lifts proximal cuticle
        & lateral paronychial fold rims (+0.65% bone len) with soft anatomical crease (0.30)
      - Returns `(bed_groups, rest_dorsal_by_finger)` for 100% aligned 3D keratin nail shells."""
    bm = bmesh.new()
    bm.from_mesh(hand_mesh_obj.data)
    bm.faces.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    crease_lay = bm.edges.layers.float.get("crease_edge") or bm.edges.layers.float.new("crease_edge")

    def opposite_edge_in_quad(face: bmesh.types.BMFace, edge: bmesh.types.BMEdge) -> bmesh.types.BMEdge | None:
        if len(face.edges) != 4:
            return None
        ev_set = set(edge.verts)
        for e in face.edges:
            if not (set(e.verts) & ev_set):
                return e
        return None

    def step_across_edge(face: bmesh.types.BMFace, edge: bmesh.types.BMEdge) -> bmesh.types.BMFace | None:
        if len(edge.link_faces) != 2:
            return None
        return edge.link_faces[0] if edge.link_faces[1] == face else edge.link_faces[1]

    nail_bed_weights: dict[int, dict[int, float]] = {}
    rest_dorsal_by_finger: dict[int, Vector] = {}

    for f_idx in range(1, 6):
        bn = f"finger{f_idx}-3.R"
        b = bones[bn]
        b_dir = (b.tail_local - b.head_local).normalized()
        blen = max(1e-5, b.length)

        # Pure topological-dihedral detector: finds the unique longitudinal midline edge flanked
        # symmetrically by two smooth inner quad columns bounded on both sides by sharp (>28 deg)
        # artist-sculpted paronychial nail-fold grooves (works identically on thumb & 4 fingers!).
        best_mid_edge = None
        best_score = -1e9
        for e in bm.edges:
            if len(e.link_faces) != 2:
                continue
            f0, f1 = e.link_faces[0], e.link_faces[1]
            if len(f0.edges) != 4 or len(f1.edges) != 4:
                continue
            emid = (e.verts[0].co + e.verts[1].co) * 0.5
            rel = emid - b.head_local
            t = rel.dot(b_dir) / blen
            if not (0.58 <= t <= 0.90):
                continue
            if (rel - b_dir * (t * blen)).length > blen * 0.75:
                continue
            edir = (e.verts[1].co - e.verts[0].co).normalized()
            if abs(edir.dot(b_dir)) < 0.78:
                continue
            opp_a = opposite_edge_in_quad(f0, e)
            opp_b = opposite_edge_in_quad(f1, e)
            if opp_a is None or opp_b is None:
                continue
            ang_a = math.degrees(opp_a.calc_face_angle(0.0))
            ang_b = math.degrees(opp_b.calc_face_angle(0.0))
            if ang_a > 24.0 or ang_b > 24.0:
                continue
            lat_a = step_across_edge(f0, opp_a)
            lat_b = step_across_edge(f1, opp_b)
            if lat_a is None or lat_b is None or len(lat_a.edges) != 4 or len(lat_b.edges) != 4:
                continue
            outer_a = opposite_edge_in_quad(lat_a, opp_a)
            outer_b = opposite_edge_in_quad(lat_b, opp_b)
            if outer_a is None or outer_b is None:
                continue
            groove_a = math.degrees(outer_a.calc_face_angle(0.0))
            groove_b = math.degrees(outer_b.calc_face_angle(0.0))
            if groove_a < 28.0 or groove_b < 28.0:
                continue
            score = (groove_a + groove_b) - (ang_a + ang_b) * 2.0
            if score > best_score:
                best_score = score
                best_mid_edge = e

        if best_mid_edge is None:
            raise RuntimeError(f"Failed to locate native midline nail edge on {bn}")

        e_dor = (best_mid_edge.link_faces[0].normal + best_mid_edge.link_faces[1].normal).normalized()
        e_dor = (e_dor - b_dir * e_dor.dot(b_dir)).normalized()
        rest_dorsal_by_finger[f_idx] = e_dor

        v_prox, v_dist = best_mid_edge.verts[0], best_mid_edge.verts[1]
        if (v_prox.co - b.head_local).dot(b_dir) > (v_dist.co - b.head_local).dot(b_dir):
            v_prox, v_dist = v_dist, v_prox

        prox_chain = []
        cur_e, cur_v = best_mid_edge, v_prox
        for _ in range(4):
            f_a, f_b = cur_e.link_faces[0], cur_e.link_faces[1]
            cross_a = next(e for e in f_a.edges if cur_v in e.verts and e != cur_e)
            cross_b = next(e for e in f_b.edges if cur_v in e.verts and e != cur_e)
            if max(math.degrees(cross_a.calc_face_angle(0.0)), math.degrees(cross_b.calc_face_angle(0.0))) > 35.0:
                break
            nxt_a = step_across_edge(f_a, cross_a)
            nxt_b = step_across_edge(f_b, cross_b)
            if nxt_a is None or nxt_b is None or len(nxt_a.edges) != 4 or len(nxt_b.edges) != 4:
                break
            shared = [e for e in nxt_a.edges if e in nxt_b.edges]
            if not shared:
                break
            nxt_e = shared[0]
            t_mid = (((nxt_e.verts[0].co + nxt_e.verts[1].co) * 0.5) - b.head_local).dot(b_dir) / blen
            if t_mid < 0.44:
                break
            prox_chain.append(nxt_e)
            cur_v = nxt_e.other_vert(cur_v)
            cur_e = nxt_e

        dist_chain = []
        cur_e, cur_v = best_mid_edge, v_dist
        for _ in range(4):
            f_a, f_b = cur_e.link_faces[0], cur_e.link_faces[1]
            cross_a = next(e for e in f_a.edges if cur_v in e.verts and e != cur_e)
            cross_b = next(e for e in f_b.edges if cur_v in e.verts and e != cur_e)
            if max(math.degrees(cross_a.calc_face_angle(0.0)), math.degrees(cross_b.calc_face_angle(0.0))) > 36.0:
                break
            nxt_a = step_across_edge(f_a, cross_a)
            nxt_b = step_across_edge(f_b, cross_b)
            if nxt_a is None or nxt_b is None or len(nxt_a.edges) != 4 or len(nxt_b.edges) != 4:
                break
            shared = [e for e in nxt_a.edges if e in nxt_b.edges]
            if not shared:
                break
            nxt_e = shared[0]
            t_mid = (((nxt_e.verts[0].co + nxt_e.verts[1].co) * 0.5) - b.head_local).dot(b_dir) / blen
            if t_mid > 0.985:
                break
            dist_chain.append(nxt_e)
            cur_v = nxt_e.other_vert(cur_v)
            cur_e = nxt_e

        mid_edges = list(reversed(prox_chain)) + [best_mid_edge] + dist_chain
        plate: set[int] = set()
        for me in mid_edges:
            f_a, f_b = me.link_faces[0], me.link_faces[1]
            opp_a = opposite_edge_in_quad(f_a, me)
            opp_b = opposite_edge_in_quad(f_b, me)
            if opp_a is None or opp_b is None:
                continue
            lat_a = step_across_edge(f_a, opp_a)
            lat_b = step_across_edge(f_b, opp_b)
            if lat_a is not None and lat_b is not None and len(lat_a.edges) == 4 and len(lat_b.edges) == 4:
                plate.update((f_a.index, f_b.index, lat_a.index, lat_b.index))

        plate_verts = {v for fi in plate for v in bm.faces[fi].verts}
        plate_center = sum((v.co for v in plate_verts), Vector((0.0, 0.0, 0.0))) / max(1, len(plate_verts))
        t_all = [(v.co - b.head_local).dot(b_dir) / blen for v in plate_verts]
        t_max_plate = max(t_all) if t_all else 0.90

        boundary_verts: set[bmesh.types.BMVert] = set()
        fold_rim_verts: set[bmesh.types.BMVert] = set()
        for fi in plate:
            for e in bm.faces[fi].edges:
                if sum(1 for lf in e.link_faces if lf.index in plate) == 1:
                    boundary_verts.update(e.verts)
                    emid_t = (((e.verts[0].co + e.verts[1].co) * 0.5) - b.head_local).dot(b_dir) / blen
                    # Crease & raise ONLY proximal cuticle & lateral paronychial folds (leave distal tip open!)
                    if emid_t < t_max_plate - 0.06:
                        e[crease_lay] = 0.30
                        fold_rim_verts.update(e.verts)

        # Recess interior nail-bed floor to create a true anatomical pocket for the 3D nail plate
        w_map: dict[int, float] = {}
        for v in plate_verts:
            if v not in boundary_verts:
                v.co -= e_dor * (blen * 0.017)
                w_map[v.index] = 1.0
            else:
                w_map[v.index] = 0.50

        # Gently plump the surrounding cuticle & lateral paronychial skin rim inward/upward
        for v in fold_rim_verts:
            inward_lat = (plate_center - v.co)
            inward_lat = inward_lat - b_dir * inward_lat.dot(b_dir) - e_dor * inward_lat.dot(e_dor)
            if inward_lat.length > 1e-6:
                inward_lat.normalize()
            v.co += e_dor * (blen * 0.0065) + inward_lat * (blen * 0.0045)
        nail_bed_weights[f_idx] = w_map

    # Subtle anatomical dorsal extensor tendon relief along metacarpals 1..4
    for mc_idx in range(1, 5):
        mc_b = bones[f"metacarpal{mc_idx}.R"]
        mc_dir = (mc_b.tail_local - mc_b.head_local).normalized()
        mc_len = max(1e-5, mc_b.length)
        e_dor_mc = (-e_palm - mc_dir * (-e_palm).dot(mc_dir)).normalized()
        e_lat_mc = mc_dir.cross(e_dor_mc).normalized()
        for v in bm.verts:
            if v.normal.dot(e_dor_mc) > 0.45:
                rel = v.co - mc_b.head_local
                s = rel.dot(mc_dir) / mc_len
                if 0.15 <= s <= 1.02:
                    lat_d = rel.dot(e_lat_mc)
                    ridge = math.exp(-((lat_d / 0.0042) ** 2)) * math.sin(math.pi * ((s - 0.15) / 0.87))
                    v.co += e_dor_mc * (0.00038 * ridge)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(hand_mesh_obj.data)
    bm.free()

    bed_groups: dict[int, str] = {}
    for f_idx, w_map in nail_bed_weights.items():
        gname = f"PVL_NailBed_{f_idx}"
        vg = hand_mesh_obj.vertex_groups.new(name=gname)
        for vi, w in w_map.items():
            vg.add([vi], w, "REPLACE")
        bed_groups[f_idx] = gname
    return bed_groups, rest_dorsal_by_finger


def build_independent_3d_anatomical_nails(
    baked_skin_obj: bpy.types.Object,
    bed_vert_indices_by_finger: dict[int, np.ndarray],
    joints: dict[str, Vector],
    joint_tails: dict[str, Vector],
    bone_dorsal_dirs: dict[str, Vector],
    nail_material: bpy.types.Material,
    parent: bpy.types.Object,
) -> tuple[bpy.types.Object, dict[int, tuple[Vector, Vector, Vector]]]:
    """Construct independent, rigid, double-curved 3D volumetric keratin fingernail shells
    (`RightHand_Nails_Mesh`) seated inside the sculpted nail-bed pockets of all 5 fingers:
      - Proximal root tucks cleanly underneath the overhanging cuticle skin fold
      - Lateral margins tuck into the paronychial grooves
      - Smooth transverse C-curve arch + gentle longitudinal convexity
      - Closed volumetric free edge (~0.7mm natural trimmed tip subtly elevated above the
        hyponychium fingertip pad, casting real raytraced contact shadows)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    skin_verts = baked_skin_obj.data.vertices

    nu = 16
    nv = 18
    nail_center_anchors: dict[int, tuple[Vector, Vector, Vector]] = {}

    for f_idx in range(1, 6):
        bn = f"finger{f_idx}-3.R"
        vids = bed_vert_indices_by_finger.get(f_idx)
        if vids is None or len(vids) < 8 or bn not in joints or bn not in joint_tails:
            raise RuntimeError(f"Missing evaluated nail-bed pocket vertices for {bn}")

        h_p = joints[bn]
        t_p = joint_tails[bn]
        seg_vec = t_p - h_p
        seg_len = max(1e-4, seg_vec.length)
        b_dir = seg_vec / seg_len

        bed_pts = [to_three(skin_verts[int(vi)].co) for vi in vids]
        bed_nrms = [to_three(skin_verts[int(vi)].normal) for vi in vids]
        avg_n = sum(bed_nrms, Vector((0.0, 0.0, 0.0)))
        bed_center = sum(bed_pts, Vector((0.0, 0.0, 0.0))) / len(bed_pts)
        radial_out = bed_center - (h_p + b_dir * (bed_center - h_p).dot(b_dir))
        dor_hint = radial_out.normalized() if radial_out.length > 1e-4 else bone_dorsal_dirs.get(bn, Vector((0.0, 1.0, 0.0)))
        e_dor = avg_n.normalized() if avg_n.length > 1e-4 else dor_hint
        if e_dor.dot(dor_hint) < 0.0:
            e_dor = -e_dor
        e_dor = (e_dor - b_dir * e_dor.dot(b_dir)).normalized()
        e_side = b_dir.cross(e_dor).normalized()

        coords_ws = np.array(
            [[(p - h_p).dot(e_side), (p - h_p).dot(b_dir), (p - h_p).dot(e_dor)] for p in bed_pts],
            dtype=np.float64,
        )
        w_mid = float(np.median(coords_ws[:, 0]))
        w_span_94 = float(np.percentile(np.abs(coords_ws[:, 0] - w_mid), 94))
        w_half = max(0.034, w_span_94 * 0.99)

        s_root_base = float(np.percentile(coords_ws[:, 1], 4)) - 0.020 * seg_len
        s_bed_end = float(np.percentile(coords_ws[:, 1], 95))
        # Short, clean, natural oval nail tip aligned snugly to the fingertip pad (NEVER sticking out like a shovel!)
        s_tip_center = s_bed_end + 0.012 * seg_len
        h_bed_med = float(np.median(coords_ws[:, 2]))

        s_centered = coords_ws[:, 1] - float(np.mean(coords_ws[:, 1]))
        slope_s = (
            float(np.dot(s_centered, coords_ws[:, 2] - float(np.mean(coords_ws[:, 2]))) / max(1e-6, np.dot(s_centered, s_centered)))
            if len(coords_ws) > 4
            else 0.0
        )
        slope_s = float(np.clip(slope_s, -0.35, 0.35))
        s_mean = float(np.mean(coords_ws[:, 1]))

        plate_thick = max(0.0042, min(0.0068, w_half * 0.056))
        c_arch_amp = w_half * (0.23 if f_idx != 1 else 0.19)
        l_arch_amp = (s_tip_center - s_root_base) * 0.052

        top_grid: list[list[bmesh.types.BMVert]] = []
        bot_grid: list[list[bmesh.types.BMVert]] = []

        for iv in range(nv + 1):
            v_frac = iv / nv
            # Rounded U-shaped cuticle base + natural oval fingertip contour (zero square corners!)
            prox_taper = 0.76 + 0.24 * min(1.0, (v_frac / 0.28) ** 0.72)
            dist_taper = 1.0 - 0.20 * (max(0.0, (v_frac - 0.68) / 0.32) ** 1.75)
            w_scale = prox_taper * dist_taper

            row_top: list[bmesh.types.BMVert] = []
            row_bot: list[bmesh.types.BMVert] = []

            for iu in range(nu + 1):
                u_frac = iu / nu
                u_sym = (u_frac - 0.5) * 2.0
                u2 = u_sym * u_sym

                w_loc = w_mid + u_sym * w_half * w_scale
                s_min_u = s_root_base + 0.075 * w_half * u2
                s_max_u = s_tip_center - 0.245 * w_half * u2
                s_loc = s_min_u + v_frac * (s_max_u - s_min_u)

                planar_h = h_bed_med + slope_s * (s_loc - s_mean)
                probe_top = h_p + b_dir * s_loc + e_side * w_loc + e_dor * (planar_h + 0.22)
                ray_start_bl = to_blender(*(probe_top))
                ray_dir_bl = to_blender(*(-e_dor)).normalized()
                hit, loc_bl, _, _ = baked_skin_obj.ray_cast(ray_start_bl, ray_dir_bl, distance=0.42)
                skin_h = (to_three(loc_bl) - h_p).dot(e_dor) if hit else (planar_h - 0.014)

                # Pure C2-smooth anatomical arch: ALWAYS convex transversely (center high, sides tucked),
                # with a uniform longitudinal distal downward curve so corners NEVER flare up!
                c_arch = (1.0 - u2) * c_arch_amp
                l_arch = math.sin(math.pi * min(1.0, v_frac * 0.94)) * l_arch_amp
                distal_curve = (max(0.0, (v_frac - 0.68) / 0.32) ** 2.0) * 0.0115

                root_emerge = min(1.0, v_frac / 0.14)
                root_emerge = root_emerge * root_emerge * (3.0 - 2.0 * root_emerge)
                lat_tuck = u2 * 0.0048

                smooth_plate_h = planar_h + c_arch + l_arch + 0.0068 - lat_tuck - distal_curve
                tucked_root_h = min(skin_h, planar_h) - 0.0048 + c_arch * 0.22
                h_top = tucked_root_h * (1.0 - root_emerge) + smooth_plate_h * root_emerge

                # Soft non-penetration floor over the central attached nail bed (tapered smoothly to 0 at v=0.88)
                if 0.10 <= v_frac <= 0.88 and abs(u_sym) <= 0.88:
                    guard_w = math.sin(math.pi * ((v_frac - 0.10) / 0.78)) * (1.0 - u2)
                    min_clear = 0.0045 * guard_w
                    if skin_h + min_clear > h_top:
                        h_top = h_top + (skin_h + min_clear - h_top) * guard_w

                h_bot = h_top - plate_thick
                p_top = h_p + b_dir * s_loc + e_side * w_loc + e_dor * h_top
                p_bot = h_p + b_dir * s_loc + e_side * w_loc + e_dor * h_bot

                row_top.append(bm.verts.new(to_blender(*p_top)))
                row_bot.append(bm.verts.new(to_blender(*p_bot)))

            top_grid.append(row_top)
            bot_grid.append(row_bot)

        # Exact 3D anchor at the true visual center of the EXPOSED fingernail plate:
        # `v = 0.00..0.18` is tucked under the overhanging cuticle fold, so the exposed nail spans
        # `v = 0.18..1.00` -> true visual center is `v ~ 0.62` (`0.66` on the shorter little fingernail).
        iu_c = nu // 2
        v_target = 0.66 if f_idx == 5 else 0.62
        vf = v_target * nv
        iv0 = max(0, min(nv - 1, int(math.floor(vf))))
        vt_frac = vf - iv0
        p_va = to_three(top_grid[iv0][iu_c].co)
        p_vb = to_three(top_grid[iv0 + 1][iu_c].co)
        nail_center_p = p_va.lerp(p_vb, vt_frac)
        nail_fwd_v = (to_three(top_grid[min(nv, iv0 + 3)][iu_c].co) - to_three(top_grid[max(0, iv0 - 4)][iu_c].co)).normalized()
        nail_side_v = (to_three(top_grid[iv0][iu_c + 2].co) - to_three(top_grid[iv0][iu_c - 2].co)).normalized()
        nail_nrm_v = nail_fwd_v.cross(nail_side_v)
        nail_nrm_v = nail_nrm_v.normalized() if nail_nrm_v.length > 1e-6 else e_dor
        if nail_nrm_v.dot(e_dor) < 0.0:
            nail_nrm_v = -nail_nrm_v
        nail_center_anchors[f_idx] = (nail_center_p, nail_fwd_v, nail_nrm_v)

        # Build top keratin plate surface with clean [0, 1]^2 anatomical UVs
        for iv in range(nv):
            v0, v1 = iv / nv, (iv + 1) / nv
            for iu in range(nu):
                u0, u1 = iu / nu, (iu + 1) / nu
                f_top = bm.faces.new((
                    top_grid[iv][iu],
                    top_grid[iv][iu + 1],
                    top_grid[iv + 1][iu + 1],
                    top_grid[iv + 1][iu],
                ))
                for loop, uv_c in zip(f_top.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                    loop[uv_layer].uv = uv_c

        # Build distal underside & volumetric rounded free-edge rim (iv >= nv - 4) so closeup views
        # from front/side/below show genuine 3D keratin plate thickness rather than paper-thin planes!
        under_start = nv - 4
        for iv in range(under_start, nv):
            v0, v1 = iv / nv, (iv + 1) / nv
            for iu in range(nu):
                u0, u1 = iu / nu, (iu + 1) / nu
                f_bot = bm.faces.new((
                    bot_grid[iv][iu],
                    bot_grid[iv + 1][iu],
                    bot_grid[iv + 1][iu + 1],
                    bot_grid[iv][iu + 1],
                ))
                for loop, uv_c in zip(f_bot.loops, ((u0, v0), (u0, v1), (u1, v1), (u1, v0))):
                    loop[uv_layer].uv = uv_c

        # Distal free-edge front rim wall
        for iu in range(nu):
            u0, u1 = iu / nu, (iu + 1) / nu
            f_rim = bm.faces.new((
                top_grid[nv][iu],
                bot_grid[nv][iu],
                bot_grid[nv][iu + 1],
                top_grid[nv][iu + 1],
            ))
            for loop, uv_c in zip(f_rim.loops, ((u0, 0.99), (u0, 0.97), (u1, 0.97), (u1, 0.99))):
                loop[uv_layer].uv = uv_c

        # Lateral rim walls along the distal free-edge overhang
        for iv in range(under_start, nv):
            v0, v1 = iv / nv, (iv + 1) / nv
            f_left = bm.faces.new((
                top_grid[iv][0],
                top_grid[iv + 1][0],
                bot_grid[iv + 1][0],
                bot_grid[iv][0],
            ))
            for loop, uv_c in zip(f_left.loops, ((0.01, v0), (0.01, v1), (0.02, v1), (0.02, v0))):
                loop[uv_layer].uv = uv_c

            f_right = bm.faces.new((
                top_grid[iv][nu],
                bot_grid[iv][nu],
                bot_grid[iv + 1][nu],
                top_grid[iv + 1][nu],
            ))
            for loop, uv_c in zip(f_right.loops, ((0.99, v0), (0.98, v0), (0.98, v1), (0.99, v1))):
                loop[uv_layer].uv = uv_c

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    nail_mesh = bpy.data.meshes.new("RightHand_Nails_Mesh")
    bm.to_mesh(nail_mesh)
    bm.free()

    nail_obj = bpy.data.objects.new("RightHand_Nails_Mesh", nail_mesh)
    bpy.context.scene.collection.objects.link(nail_obj)
    nail_obj.data.materials.append(nail_material)
    nail_obj.parent = parent
    # Split sharp rim edges (>42 deg) + WeightedNormal so underside normals NEVER darken the top nail plate rim!
    set_smooth_with_sharp_edges(nail_obj, angle_deg=42.0)
    return nail_obj, nail_center_anchors


def _rotate_pose_bone_world(
    arm_obj: bpy.types.Object,
    bone_name: str,
    world_axis_blender: Vector,
    angle_deg: float,
) -> None:
    """Rotate a pose bone around a world-space axis (in Blender coordinates) using its
    current evaluated bone matrix, independent of internal bone roll."""
    pb = arm_obj.pose.bones.get(bone_name)
    if pb is None:
        return
    bpy.context.view_layer.update()
    world_rot = (arm_obj.matrix_world @ pb.matrix).to_3x3().normalized()
    local_axis = world_rot.inverted() @ world_axis_blender.normalized()
    q_delta = Quaternion(local_axis.normalized(), math.radians(angle_deg))
    pb.rotation_mode = "QUATERNION"
    pb.rotation_quaternion = pb.rotation_quaternion @ q_delta


def build_real_right_hand(
    root: bpy.types.Object,
    mat_arrow: bpy.types.Material,
) -> bpy.types.Object:
    """Pose the CC0 MakeHuman/MPFB2 anatomical right hand at TRUE 1:1 human proportions
    gripping the solenoid, construct independent 3D volumetric keratin fingernails inside
    sculpted nail-bed pockets, bake real Cycles AO + raytraced tissue translucency + 2K
    silky chromophore skin PBR maps, and place sleek unobtrusive dorsal arrows."""
    if not VENDOR_HAND_BLEND.exists():
        raise FileNotFoundError(f"Missing CC0 MakeHuman hand asset: {VENDOR_HAND_BLEND}")

    hand_group = make_empty("RightHand_Assembly", root)
    skin_group = make_empty("RightHand_Skin_Group", hand_group)
    arrows_group = make_empty("Hand_FingerArrows_Group", hand_group)

    with bpy.data.libraries.load(str(VENDOR_HAND_BLEND), link=False) as (data_from, data_to):
        data_to.objects = [n for n in data_from.objects if n in ("MPFB2_RightHand", "MPFB2_RightHand_Rig")]

    arm_obj = None
    hand_mesh_obj = None
    for o in data_to.objects:
        if o is None:
            continue
        bpy.context.scene.collection.objects.link(o)
        if o.type == "ARMATURE":
            arm_obj = o
        elif o.type == "MESH":
            hand_mesh_obj = o

    if arm_obj is None or hand_mesh_obj is None:
        raise RuntimeError("Failed to load MPFB2_RightHand and MPFB2_RightHand_Rig")

    bones = arm_obj.data.bones
    wrist_p = bones["wrist.R"].head_local.copy()
    index_mcp = bones["finger2-1.R"].head_local.copy()
    middle_mcp = bones["finger3-1.R"].head_local.copy()
    pinky_mcp = bones["finger5-1.R"].head_local.copy()
    thumb_tip = bones["finger1-3.R"].tail_local.copy()

    raw_thumb = (index_mcp - pinky_mcp).normalized()
    raw_finger = middle_mcp - wrist_p
    e_finger = (raw_finger - raw_thumb * raw_thumb.dot(raw_finger)).normalized()
    e_thumb = raw_thumb
    e_palm = e_thumb.cross(e_finger).normalized()
    if (thumb_tip - middle_mcp).dot(e_palm) < 0.0:
        e_palm = -e_palm
        e_finger = e_palm.cross(e_thumb).normalized()

    t_thumb = to_blender(1.0, 0.0, 0.0)
    t_finger = to_blender(0.0, 1.0, 0.0)
    t_palm = to_blender(0.0, 0.0, 1.0)

    src_m = Matrix((
        (e_thumb.x, e_finger.x, e_palm.x),
        (e_thumb.y, e_finger.y, e_palm.y),
        (e_thumb.z, e_finger.z, e_palm.z),
    ))
    dst_m = Matrix((
        (t_thumb.x, t_finger.x, t_palm.x),
        (t_thumb.y, t_finger.y, t_palm.y),
        (t_thumb.z, t_finger.z, t_palm.z),
    ))
    rot_3 = dst_m @ src_m.transposed()
    det = rot_3.determinant()
    print(f"[SOLENOID_AMPERE_3D] MakeHuman hand frame det={det:.4f} (must be +1.0, zero mirroring)")
    if det < 0.5:
        raise RuntimeError(f"Hand orientation matrix is mirrored (det={det:.4f})!")

    # Authentic human hand-to-apparatus scale: 4-finger knuckle span (~6.36 cm) maps to 1.28 units
    # (outer 4-finger grip width ~1.50 units, sitting cleanly inside the 1.85-unit coil leads while
    # allowing 100% natural 1:1 human finger lengths to wrap over the top onto the front +Z face!)
    # Proportion: 4-finger knuckle span (~6.36 cm) maps to 1.15 units (sitting cleanly inside the
    # central turns of the 1.85-unit solenoid), paired with harmoniously slender, elongated
    # hand-model phalanges so BOTH middle and distal phalanges (+ 3D fingernails) of all 4 fingers
    # wrap over the top and display clearly across the front (+Z) face!
    knuckle_span = (index_mcp - pinky_mcp).length
    hand_scale = 1.15 / max(1e-4, knuckle_span)

    for f_idx in range(1, 6):
        for seg_j in range(1, 4):
            bn = f"finger{f_idx}-{seg_j}.R"
            if bn in bones:
                bones[bn].inherit_scale = "NONE"

    # Harmoniously slender hand-model proportions: smooth proximal->middle->distal ratio across
    # all 4 fingers so middle + distal segments wrap clearly onto the front face with natural grace!
    finger_len_scales: dict[str, float] = {
        "finger1-1.R": 0.88, "finger1-2.R": 0.86, "finger1-3.R": 0.88,
        "finger2-1.R": 1.35, "finger2-2.R": 1.48, "finger2-3.R": 1.25,
        "finger3-1.R": 1.33, "finger3-2.R": 1.48, "finger3-3.R": 1.24,
        "finger4-1.R": 1.37, "finger4-2.R": 1.52, "finger4-3.R": 1.26,
        "finger5-1.R": 1.54, "finger5-2.R": 1.66, "finger5-3.R": 1.32,
    }

    rot_4 = rot_3.to_4x4()
    scale_4 = Matrix.Scale(hand_scale, 4)
    rs_base = rot_4 @ scale_4

    # Sculpt recessed nail-bed pockets, cuticle/paronychial skin folds & subtle dorsal extensor tendons
    nail_bed_group_names, rest_dorsal_by_finger = sculpt_nail_bed_pockets_and_tendons_on_base_mesh(
        hand_mesh_obj, bones, e_palm, e_thumb
    )

    # Tag anatomical palmar pad vertex groups BEFORE posing
    mc_names = [f"metacarpal{i}.R" for i in range(1, 5)]
    bone_names = [f"finger{f}-{j}.R" for f in range(2, 6) for j in range(1, 4)]
    pad_group_names: dict[str, str] = {}

    for name in bone_names:
        bone = bones[name]
        axis = bone.tail_local - bone.head_local
        blen = max(1e-5, axis.length)
        adir = axis / blen
        gid = hand_mesh_obj.vertex_groups[name].index
        palmar_projs = []
        cand_verts = []
        for v in hand_mesh_obj.data.vertices:
            w = next((g.weight for g in v.groups if g.group == gid), 0.0)
            if w > 0.30:
                rel = v.co - bone.head_local
                t = rel.dot(adir) / blen
                if 0.24 <= t <= 0.78:
                    p_off = rel - adir * rel.dot(adir)
                    p_palm = p_off.dot(e_palm)
                    p_lat = abs(p_off.dot(e_thumb))
                    if p_palm > 0.0 and p_lat < blen * 0.38 and v.normal.dot(e_palm) > 0.22:
                        palmar_projs.append(p_palm)
                        cand_verts.append((v.index, p_palm))
        if not cand_verts:
            raise RuntimeError(f"Missing palmar contact patch: {name}")
        p_thresh = np.percentile(palmar_projs, 45)
        pad_vids = [vi for vi, pp in cand_verts if pp >= p_thresh]
        vg_pad = hand_mesh_obj.vertex_groups.new(name=f"PVL_Pad_{name}")
        vg_pad.add(pad_vids, 1.0, "REPLACE")
        pad_group_names[name] = vg_pad.name

    for mc_name in mc_names:
        mc_b = bones[mc_name]
        axis = mc_b.tail_local - mc_b.head_local
        blen = max(1e-5, axis.length)
        adir = axis / blen
        gid = hand_mesh_obj.vertex_groups[mc_name].index
        mc_projs = []
        mc_cands = []
        for v in hand_mesh_obj.data.vertices:
            w = next((g.weight for g in v.groups if g.group == gid), 0.0)
            if w > 0.20:
                rel = v.co - mc_b.head_local
                t = rel.dot(adir) / blen
                p_palm = (rel - adir * rel.dot(adir)).dot(e_palm)
                if 0.45 <= t <= 1.08 and p_palm > 0.003 and v.normal.dot(e_palm) > 0.30:
                    mc_projs.append(p_palm)
                    mc_cands.append((v.index, p_palm))
        if not mc_cands:
            raise RuntimeError(f"Missing metacarpal palmar pad: {mc_name}")
        p_th = np.percentile(mc_projs, 40)
        vg_mc = hand_mesh_obj.vertex_groups.new(name=f"PVL_Pad_{mc_name}")
        vg_mc.add([vi for vi, pp in mc_cands if pp >= p_th], 1.0, "REPLACE")
        pad_group_names[mc_name] = vg_mc.name

    # Restrained CorrectiveSmooth (factor=0.34, iterations=3) preserves realistic knuckle bone contours!
    cs = hand_mesh_obj.modifiers.new(name="CorrectiveSmooth", type="CORRECTIVE_SMOOTH")
    cs.factor = 0.34
    cs.iterations = 3
    cs.smooth_type = "LENGTH_WEIGHTED"

    sub = hand_mesh_obj.modifiers.new(name="Subsurf", type="SUBSURF")
    sub.levels = 2
    sub.render_levels = 2

    axis_curl = to_blender(1.0, 0.0, 0.0)
    axis_splay = to_blender(0.0, 0.0, 1.0)
    axis_thumb_abduct = to_blender(0.0, 1.0, 0.0)

    TARGET_PAD_CLEARANCE = 0.0050
    MIN_SAFE_CLEARANCE = 0.0022
    PALM_TILT_DEG = 16.0
    WRIST_FLEX_DEG = 8.0

    def set_arm_transform(mcp_y: float, mcp_z: float, tilt_deg: float = PALM_TILT_DEG) -> None:
        tilt_bl = Matrix.Rotation(math.radians(tilt_deg), 4, "X")
        rs_m = tilt_bl @ rs_base
        target_mcp_bl = to_blender(-0.04, mcp_y, mcp_z)
        arm_obj.matrix_world = Matrix.Translation(target_mcp_bl - (rs_m @ middle_mcp)) @ rs_m

    def apply_base_splay_and_thumb(thumb_abduct_deg: float = 34.0) -> None:
        for pb in arm_obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = Quaternion((1.0, 0.0, 0.0, 0.0))
            sy = finger_len_scales.get(pb.name, 1.0)
            pb.scale = Vector((1.0, sy, 1.0))
        bpy.context.view_layer.update()

        _rotate_pose_bone_world(arm_obj, "wrist.R", axis_curl, WRIST_FLEX_DEG)
        bpy.context.view_layer.update()

        # Natural cohesive human grip adduction parallel to the helical turns
        target_dx = {"finger2": -0.150, "finger3": -0.020, "finger4": +0.025, "finger5": +0.075}
        for prefix, t_dx in target_dx.items():
            bname = f"{prefix}-1.R"
            pb = arm_obj.pose.bones[bname]
            p_head = arm_obj.matrix_world @ pb.head
            p_tail = arm_obj.matrix_world @ pb.tail
            seg_bl = (p_tail - p_head).normalized()
            splay_ax = seg_bl.cross(Vector((1.0, 0.0, 0.0)))
            splay_ax = splay_ax.normalized() if splay_ax.length > 1e-4 else axis_splay
            best_s, best_err = 0.0, 1e9
            q0 = pb.rotation_quaternion.copy()
            for s_deg in np.linspace(-26.0, 26.0, 53):
                pb.rotation_quaternion = q0.copy()
                _rotate_pose_bone_world(arm_obj, bname, splay_ax, float(s_deg))
                bpy.context.view_layer.update()
                d3 = to_three(arm_obj.matrix_world @ pb.tail) - to_three(arm_obj.matrix_world @ pb.head)
                dx_norm = d3.x / max(1e-4, d3.length)
                err = abs(dx_norm - t_dx)
                if err < best_err:
                    best_err = err
                    best_s = float(s_deg)
            pb.rotation_quaternion = q0.copy()
            _rotate_pose_bone_world(arm_obj, bname, splay_ax, best_s)

        # Solve thumb pitch in world space so 1:1 proportional thumb points horizontally along +X_three
        pb_t1 = arm_obj.pose.bones["finger1-1.R"]
        pb_t2 = arm_obj.pose.bones["finger1-2.R"]
        pb_t3 = arm_obj.pose.bones["finger1-3.R"]
        q_t1_0 = pb_t1.rotation_quaternion.copy()
        q_t2_0 = pb_t2.rotation_quaternion.copy()
        q_t3_0 = pb_t3.rotation_quaternion.copy()

        def _eval_thumb_pitch(pitch_deg: float) -> float:
            pb_t1.rotation_quaternion = q_t1_0.copy()
            pb_t2.rotation_quaternion = q_t2_0.copy()
            pb_t3.rotation_quaternion = q_t3_0.copy()
            _rotate_pose_bone_world(arm_obj, "finger1-1.R", axis_splay, pitch_deg)
            _rotate_pose_bone_world(arm_obj, "finger1-1.R", axis_thumb_abduct, thumb_abduct_deg)
            _rotate_pose_bone_world(arm_obj, "finger1-2.R", axis_splay, -5.0)
            _rotate_pose_bone_world(arm_obj, "finger1-2.R", axis_thumb_abduct, +5.0)
            _rotate_pose_bone_world(arm_obj, "finger1-3.R", axis_splay, -3.0)
            bpy.context.view_layer.update()
            p0 = to_three(arm_obj.matrix_world @ pb_t1.head)
            p1 = to_three(arm_obj.matrix_world @ pb_t3.tail)
            dv = p1 - p0
            return dv.y / max(1e-5, dv.length)

        p_grid = np.linspace(-80.0, 20.0, 41)
        p_vals = [_eval_thumb_pitch(float(pd)) for pd in p_grid]
        best_pi = min(range(len(p_grid)), key=lambda i: abs(p_vals[i]))
        p_lo = float(p_grid[max(0, best_pi - 1)])
        p_hi = float(p_grid[min(len(p_grid) - 1, best_pi + 1)])
        v_lo = _eval_thumb_pitch(p_lo)
        for _ in range(12):
            p_mid = 0.5 * (p_lo + p_hi)
            v_mid = _eval_thumb_pitch(p_mid)
            if (v_lo >= 0.0 and v_mid >= 0.0) or (v_lo <= 0.0 and v_mid <= 0.0):
                p_lo, v_lo = p_mid, v_mid
            else:
                p_hi = p_mid
        _eval_thumb_pitch(0.5 * (p_lo + p_hi))

    set_arm_transform(-0.02, -0.76)
    apply_base_splay_and_thumb()
    bpy.context.view_layer.update()
    dg0 = bpy.context.evaluated_depsgraph_get()
    ev0 = hand_mesh_obj.evaluated_get(dg0)

    vg_index_map = {vg.name: vg.index for vg in ev0.vertex_groups}
    all_rig_bones = [
        "lowerarm02.R", "wrist.R",
        *mc_names,
        "finger1-1.R", "finger1-2.R", "finger1-3.R",
        *bone_names,
    ]
    rig_gid_to_name = {vg_index_map[bn]: bn for bn in all_rig_bones if bn in vg_index_map}
    pad_gid_by_key = {k: vg_index_map[gname] for k, gname in pad_group_names.items()}
    bed_gid_by_finger = {f_idx: vg_index_map[gname] for f_idx, gname in nail_bed_group_names.items()}

    dom_lists: dict[str, list[int]] = {bn: [] for bn in all_rig_bones}
    temp_pad_lists: dict[str, list[int]] = {k: [] for k in pad_group_names}
    temp_bed_lists: dict[int, list[int]] = {f_idx: [] for f_idx in range(1, 6)}

    for vi, v in enumerate(ev0.data.vertices):
        best_b = "wrist.R"
        best_w = -1.0
        for g in v.groups:
            bname = rig_gid_to_name.get(g.group)
            if bname is not None and g.weight > best_w:
                best_w = g.weight
                best_b = bname
        dom_lists[best_b].append(vi)
        gmap = {g.group: g.weight for g in v.groups}
        for k, pgid in pad_gid_by_key.items():
            if gmap.get(pgid, 0.0) > 0.45:
                temp_pad_lists[k].append(vi)
        for f_idx, bgid in bed_gid_by_finger.items():
            if gmap.get(bgid, 0.0) > 0.22:
                temp_bed_lists[f_idx].append(vi)

    sub_pad_ids: dict[str, np.ndarray] = {}
    for k, lst in temp_pad_lists.items():
        if not lst:
            raise RuntimeError(f"Subdivided pad vertex set empty for {k}")
        sub_pad_ids[k] = np.array(lst, dtype=np.int32)
    bed_vert_ids: dict[int, np.ndarray] = {
        f_idx: np.array(lst, dtype=np.int32) for f_idx, lst in temp_bed_lists.items()
    }
    dom_ids: dict[str, np.ndarray] = {k: np.array(lst, dtype=np.int32) for k, lst in dom_lists.items()}
    palm_all_pad_ids = np.unique(np.concatenate([sub_pad_ids[mc] for mc in mc_names]))
    wrist_base_ids = np.unique(np.concatenate([dom_ids["lowerarm02.R"], dom_ids["wrist.R"]]))
    thumb_all_ids = np.unique(np.concatenate([dom_ids["finger1-1.R"], dom_ids["finger1-2.R"], dom_ids["finger1-3.R"]]))

    def eval_three_xyz() -> np.ndarray:
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        ev = hand_mesh_obj.evaluated_get(dg)
        n_v = len(ev.data.vertices)
        co_local = np.empty(n_v * 3, dtype=np.float32)
        ev.data.vertices.foreach_get("co", co_local)
        co_bl = co_local.reshape((n_v, 3))
        mw = np.array(ev.matrix_world, dtype=np.float32)
        world_bl = co_bl @ mw[:3, :3].T + mw[:3, 3]
        return np.column_stack((world_bl[:, 0], world_bl[:, 2], -world_bl[:, 1]))

    # Step 1: Seat the upright palm against the upper-back arc (y in [0.42, 0.50]) so 1:1 human
    # phalanges wrap naturally over the top crest onto the front (+Z) face while keeping palm pads snug!
    THUMB_ABDUCT_DEG = 34.0
    guard_palm = np.unique(np.concatenate([wrist_base_ids, *(dom_ids[mc] for mc in mc_names)]))

    def _solve_palm_z_for_y(y_anchor: float) -> tuple[float, float]:
        lo_z, hi_z = -1.35, -0.32
        for _ in range(18):
            mid_z = 0.5 * (lo_z + hi_z)
            set_arm_transform(y_anchor, mid_z, PALM_TILT_DEG)
            apply_base_splay_and_thumb(THUMB_ABDUCT_DEG)
            xyz = eval_three_xyz()
            r_clear = np.hypot(xyz[:, 1], xyz[:, 2]) - WIRE_OUTER_ENVELOPE
            mc2_pad_c = float(np.percentile(r_clear[sub_pad_ids["metacarpal2.R"]], 12))
            gp_in = guard_palm[np.abs(xyz[guard_palm, 0]) <= COIL_HALF_LEN + WIRE_RADIUS + 0.06]
            gp_min = float(np.min(r_clear[gp_in])) if len(gp_in) else 1.0
            eff_c = min(mc2_pad_c - TARGET_PAD_CLEARANCE, gp_min - MIN_SAFE_CLEARANCE)
            if eff_c > 0.0:
                lo_z = mid_z
            else:
                hi_z = mid_z
        set_arm_transform(y_anchor, lo_z, PALM_TILT_DEG)
        apply_base_splay_and_thumb(THUMB_ABDUCT_DEG)
        xyz = eval_three_xyz()
        r_clear = np.hypot(xyz[:, 1], xyz[:, 2]) - WIRE_OUTER_ENVELOPE
        palm_p10 = float(np.percentile(r_clear[palm_all_pad_ids], 10))
        return lo_z, palm_p10

    # Seat the palm center squarely on the back equator (putting MCP knuckles at y ~ 0.46..0.52 on the
    # upper-back shoulder) so proximal phalanges clear the top crest effortlessly and BOTH middle &
    # distal phalanges of ALL 4 fingers drape cleanly down the front (+Z) face!
    best_y, solved_mcp_z, best_palm_p10 = 0.46, -0.88, 1e9
    for cand_y in (0.42, 0.46, 0.50, 0.53):
        cz, cp10 = _solve_palm_z_for_y(cand_y)
        if cp10 < best_palm_p10:
            best_y, solved_mcp_z, best_palm_p10 = cand_y, cz, cp10
    mcp_y_anchor = best_y
    set_arm_transform(mcp_y_anchor, solved_mcp_z, PALM_TILT_DEG)
    apply_base_splay_and_thumb(THUMB_ABDUCT_DEG)
    print(f"[HAND_CONTACT] palm_anchor y={mcp_y_anchor:.2f}, z={solved_mcp_z:.4f}, palm_p10={best_palm_p10:.4f}", flush=True)

    for try_abd in (38.0, 44.0, 50.0, 56.0):
        xyz_th = eval_three_xyz()
        th_in = thumb_all_ids[np.abs(xyz_th[thumb_all_ids, 0]) <= COIL_HALF_LEN + WIRE_RADIUS + 0.06]
        if not len(th_in):
            break
        th_c = float(np.min(np.hypot(xyz_th[th_in, 1], xyz_th[th_in, 2]) - WIRE_OUTER_ENVELOPE))
        if th_c >= 0.008:
            break
        THUMB_ABDUCT_DEG = try_abd
        apply_base_splay_and_thumb(THUMB_ABDUCT_DEG)

    # Step 2: Proximal-to-Distal Forward Cylindrical Tangency Solver
    chain_by_ray = {
        f: [f"metacarpal{f - 1}.R", f"finger{f}-1.R", f"finger{f}-2.R", f"finger{f}-3.R"]
        for f in range(2, 6)
    }
    all_chain_bones = [bn for f in range(2, 6) for bn in chain_by_ray[f]]
    base_quats = {bn: arm_obj.pose.bones[bn].rotation_quaternion.copy() for bn in all_chain_bones}

    seg_bounds = {
        0: (-10.0, 24.0),
        1: (12.0, 68.0),
        2: (14.0, 68.0),
        3: (10.0, 54.0),
    }
    solved_angles: dict[str, float] = {
        bn: (0.0 if bn.startswith("metacarpal") else 10.0)
        for bn in all_chain_bones
    }

    def apply_ray_angles(f_idx: int) -> None:
        ray_bones = chain_by_ray[f_idx]
        for bn in ray_bones:
            arm_obj.pose.bones[bn].rotation_quaternion = base_quats[bn].copy()
        bpy.context.view_layer.update()
        for bn in ray_bones:
            _rotate_pose_bone_world(arm_obj, bn, axis_curl, solved_angles[bn])

    for f_idx in range(2, 6):
        apply_ray_angles(f_idx)

    for sweep in range(2):
        for f_idx in range(2, 6):
            ray_bones = chain_by_ray[f_idx]
            for seg_k, bn in enumerate(ray_bones):
                full_lo, full_hi = seg_bounds[seg_k]
                if sweep == 0:
                    lo_a, hi_a = full_lo, full_hi
                    for down_bn in ray_bones[seg_k + 1 :]:
                        solved_angles[down_bn] = 12.0
                else:
                    cur_a = solved_angles[bn]
                    lo_a = full_lo
                    hi_a = min(full_hi, cur_a + 14.0)

                pad_ids = sub_pad_ids[bn]
                own_ids = np.unique(np.concatenate([pad_ids, dom_ids[bn]]))
                up_phalanx_ids = (
                    np.unique(np.concatenate([dom_ids[ray_bones[m]] for m in range(1, seg_k)]))
                    if seg_k >= 2
                    else np.array([], dtype=np.int32)
                )
                mc_guard_ids = dom_ids[ray_bones[0]]
                seg_safe_min = MIN_SAFE_CLEARANCE + (3 - seg_k) * 0.0012

                def eval_pad_and_min(deg_val: float) -> tuple[float, float]:
                    solved_angles[bn] = deg_val
                    apply_ray_angles(f_idx)
                    xyz_cur = eval_three_xyz()
                    r_clear = np.hypot(xyz_cur[:, 1], xyz_cur[:, 2]) - WIRE_OUTER_ENVELOPE
                    pad_p12 = float(np.percentile(r_clear[pad_ids], 12))
                    in_span = np.abs(xyz_cur[own_ids, 0]) <= COIL_HALF_LEN + WIRE_RADIUS + 0.06
                    g_active = own_ids[in_span]
                    seg_min = float(np.min(r_clear[g_active])) if len(g_active) else pad_p12
                    if len(up_phalanx_ids):
                        up_in = up_phalanx_ids[np.abs(xyz_cur[up_phalanx_ids, 0]) <= COIL_HALF_LEN + WIRE_RADIUS + 0.06]
                        if len(up_in):
                            up_min = float(np.min(r_clear[up_in]))
                            if up_min < 0.0008:
                                seg_min = min(seg_min, up_min)
                    if seg_k == 1:
                        mc_in = mc_guard_ids[np.abs(xyz_cur[mc_guard_ids, 0]) <= COIL_HALF_LEN + WIRE_RADIUS + 0.06]
                        if len(mc_in):
                            mc_min = float(np.min(r_clear[mc_in]))
                            if mc_min < 0.0006:
                                seg_min = min(seg_min, mc_min)
                    return pad_p12, seg_min

                if bn in ("metacarpal1.R", "finger2-1.R"):
                    seg_target_c = 0.015
                else:
                    seg_target_c = TARGET_PAD_CLEARANCE

                grid_a = np.linspace(lo_a, hi_a, 15 if sweep == 0 else 11)
                samples = [eval_pad_and_min(float(a)) for a in grid_a]
                margins = [min(p12 - seg_target_c, smin - seg_safe_min) for p12, smin in samples]

                crossings = [i for i in range(len(margins) - 1) if margins[i] >= 0.0 and margins[i + 1] <= 0.0]
                if crossings:
                    ci = crossings[-1]
                    b_lo, b_hi = float(grid_a[ci]), float(grid_a[ci + 1])
                    for _ in range(11):
                        b_mid = 0.5 * (b_lo + b_hi)
                        p12_m, smin_m = eval_pad_and_min(b_mid)
                        if min(p12_m - seg_target_c, smin_m - seg_safe_min) >= 0.0:
                            b_lo = b_mid
                        else:
                            b_hi = b_mid
                    best_a = b_lo
                else:
                    feasible = [i for i, (_, smin) in enumerate(samples) if smin >= seg_safe_min]
                    if feasible:
                        best_i = min(feasible, key=lambda i: abs(samples[i][0] - seg_target_c))
                    else:
                        best_i = int(np.argmax([smin for _, smin in samples]))
                    r_lo = float(grid_a[max(0, best_i - 1)])
                    r_hi = float(grid_a[min(len(grid_a) - 1, best_i + 1)])
                    sub_grid = np.linspace(r_lo, r_hi, 9)
                    sub_s = [eval_pad_and_min(float(a)) for a in sub_grid]
                    sub_feas = [i for i, (_, smin) in enumerate(sub_s) if smin >= seg_safe_min]
                    if sub_feas:
                        bi2 = min(sub_feas, key=lambda i: abs(sub_s[i][0] - seg_target_c))
                    else:
                        bi2 = int(np.argmax([smin for _, smin in sub_s]))
                    best_a = float(sub_grid[bi2])

                solved_angles[bn] = best_a
                apply_ray_angles(f_idx)
        print(
            f"[HAND_CONTACT] sweep={sweep + 1}/2 phalanx_angles="
            + ", ".join(f"{k}:{solved_angles[k]:.1f}d" for k in bone_names),
            flush=True,
        )

    xyz_pre = eval_three_xyz()
    near_pre = (np.abs(xyz_pre[:, 0]) <= COIL_HALF_LEN + WIRE_RADIUS + 0.06) & (
        np.hypot(xyz_pre[:, 1], xyz_pre[:, 2]) <= WIRE_OUTER_ENVELOPE + 0.35
    )
    min_cyl_pre = float(np.min(np.hypot(xyz_pre[near_pre, 1], xyz_pre[near_pre, 2]) - WIRE_OUTER_ENVELOPE))
    if min_cyl_pre < 0.0015:
        nudge = (0.0020 - min_cyl_pre)
        arm_obj.matrix_world = Matrix.Translation(to_blender(0.0, nudge * 0.75, -nudge * 0.85)) @ arm_obj.matrix_world
        bpy.context.view_layer.update()

    sub_pad_ids["palm"] = palm_all_pad_ids

    # Extract true posed bone frames BEFORE freezing mesh (using each finger's exact rest dorsal normal, including rotated thumb!)
    joints: dict[str, Vector] = {}
    joint_tails: dict[str, Vector] = {}
    bone_dorsal_dirs: dict[str, Vector] = {}
    arm_rot3 = arm_obj.matrix_world.to_3x3().normalized()
    for pb in arm_obj.pose.bones:
        joints[pb.name] = to_three(arm_obj.matrix_world @ pb.head)
        joint_tails[pb.name] = to_three(arm_obj.matrix_world @ pb.tail)
        rest_rot = pb.bone.matrix_local.to_3x3().normalized()
        pose_rot_local = pb.matrix.to_3x3().normalized()
        rest_dor = -e_palm
        if pb.name.startswith("finger") and len(pb.name) >= 7 and pb.name[6].isdigit():
            rest_dor = rest_dorsal_by_finger.get(int(pb.name[6]), -e_palm)
        dorsal_bl = (arm_rot3 @ pose_rot_local @ rest_rot.inverted() @ rest_dor).normalized()
        bone_dorsal_dirs[pb.name] = to_three(dorsal_bl).normalized()

    xyz_skin = eval_three_xyz()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = hand_mesh_obj.evaluated_get(depsgraph)
    baked_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
    baked_mesh.name = "RightHand_Anatomical_Mesh"
    baked_mesh.transform(eval_obj.matrix_world)

    bpy.data.objects.remove(hand_mesh_obj, do_unlink=True)
    bpy.data.objects.remove(arm_obj, do_unlink=True)

    repack_hand_uv_high_density(baked_mesh)
    for poly in baked_mesh.polygons:
        poly.use_smooth = True
        poly.material_index = 0

    baked_obj = bpy.data.objects.new("RightHand_Anatomical_Mesh", baked_mesh)
    bpy.context.scene.collection.objects.link(baked_obj)
    baked_obj.vertex_groups.clear()
    baked_obj.parent = skin_group
    bpy.context.view_layer.update()

    # Construct independent 3D volumetric keratin nail plates seated inside the sculpted nail-bed pockets!
    nail_alb, nail_orm, nail_nrm = bake_anatomical_nail_textures(tex_size=512)
    mat_nail = make_realistic_skin_material("RightHand_Nail_Mat", nail_alb, nail_orm, nail_nrm, is_nail=True)
    nails_obj, nail_center_anchors = build_independent_3d_anatomical_nails(
        baked_obj,
        bed_vert_ids,
        joints,
        joint_tails,
        bone_dorsal_dirs,
        mat_nail,
        skin_group,
    )
    bpy.context.view_layer.update()

    # Step 3: Exact verification of BOTH skin AND 3D fingernails against cylindrical envelope & dual-winding 3D wires
    nail_co_bl = np.array([tuple(v.co) for v in nails_obj.data.vertices], dtype=np.float32)
    xyz_nails = np.column_stack((nail_co_bl[:, 0], nail_co_bl[:, 2], -nail_co_bl[:, 1]))
    xyz_final = np.vstack([xyz_skin, xyz_nails])

    def build_complete_wire_segments(winding_sign: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        lead_l = np.column_stack((
            np.full(8, -COIL_HALF_LEN),
            np.linspace(-0.98, 0.0, 8),
            np.full(8, winding_sign * COIL_RADIUS),
        ))
        ht = np.linspace(0.0, 13.0 * math.pi, 13 * 28 + 1)
        hx = np.linspace(-COIL_HALF_LEN, COIL_HALF_LEN, len(ht))
        helix_pts = np.column_stack((hx, COIL_RADIUS * np.sin(ht), winding_sign * COIL_RADIUS * np.cos(ht)))
        lead_r = np.column_stack((
            np.full(8, COIL_HALF_LEN),
            np.linspace(0.0, -0.98, 8),
            np.full(8, -winding_sign * COIL_RADIUS),
        ))
        poly = np.vstack([lead_l[:-1], helix_pts, lead_r[1:]])
        sa = poly[:-1]
        sv = poly[1:] - poly[:-1]
        sl2 = np.maximum(1e-10, np.einsum("ij,ij->i", sv, sv))
        return sa, sv, sl2

    seg_a_A, seg_v_A, seg_l2_A = build_complete_wire_segments(-1.0)
    seg_a_B, seg_v_B, seg_l2_B = build_complete_wire_segments(+1.0)

    def exact_wire_clearances(points: np.ndarray, sa: np.ndarray, sv: np.ndarray, sl2: np.ndarray) -> np.ndarray:
        out = np.full(len(points), np.inf, dtype=np.float64)
        for st in range(0, len(points), 64):
            q = points[st : st + 64]
            rel = q[:, None, :] - sa[None, :, :]
            u = np.clip(np.einsum("nsi,si->ns", rel, sv) / sl2[None, :], 0.0, 1.0)
            delta = rel - u[:, :, None] * sv[None, :, :]
            d = np.sqrt(np.min(np.einsum("nsi,nsi->ns", delta, delta), axis=1))
            out[st : st + len(q)] = d - WIRE_RADIUS
        return out

    near_coil_mask = (np.abs(xyz_final[:, 0]) <= COIL_HALF_LEN + WIRE_RADIUS + 0.06) & (
        np.hypot(xyz_final[:, 1], xyz_final[:, 2]) <= WIRE_OUTER_ENVELOPE + 0.35
    )
    near_pts = xyz_final[near_coil_mask]
    near_pts_yaw = near_pts.copy()
    near_pts_yaw[:, 0] = -near_pts_yaw[:, 0]
    near_pts_yaw[:, 2] = -near_pts_yaw[:, 2]

    cyl_clear_skin = np.hypot(xyz_skin[:, 1], xyz_skin[:, 2]) - WIRE_OUTER_ENVELOPE
    cyl_min_near = float(np.min(np.hypot(near_pts[:, 1], near_pts[:, 2]) - WIRE_OUTER_ENVELOPE))
    wire_clear_A = exact_wire_clearances(near_pts, seg_a_A, seg_v_A, seg_l2_A)
    wire_clear_B = exact_wire_clearances(near_pts, seg_a_B, seg_v_B, seg_l2_B)
    wire_clear_A_yaw = exact_wire_clearances(near_pts_yaw, seg_a_A, seg_v_A, seg_l2_A)
    wire_clear_B_yaw = exact_wire_clearances(near_pts_yaw, seg_a_B, seg_v_B, seg_l2_B)

    final_min_r = float(min(
        np.min(wire_clear_A),
        np.min(wire_clear_B),
        np.min(wire_clear_A_yaw),
        np.min(wire_clear_B_yaw),
    ))
    final_pen = int(
        np.count_nonzero(wire_clear_A < -0.0005)
        + np.count_nonzero(wire_clear_B < -0.0005)
    )

    patch_stats: dict[str, dict[str, float]] = {}
    gaps_p10: dict[str, float] = {}
    for label_k, ids in [("palm_pad", sub_pad_ids["palm"])] + [(b, sub_pad_ids[b]) for b in bone_names]:
        d_env = cyl_clear_skin[ids]
        p10_v = float(np.percentile(d_env, 10))
        gaps_p10[label_k] = p10_v
        patch_stats[label_k] = {
            "min": float(np.min(d_env)),
            "p10": p10_v,
            "median": float(np.median(d_env)),
            "p90": float(np.percentile(d_env, 90)),
            "max": float(np.max(d_env)),
        }

    max_phalanx_p10 = max(gaps_p10[b] for b in bone_names)
    min_phalanx_min = min(patch_stats[b]["min"] for b in bone_names)
    mean_phalanx_p10 = float(np.mean([gaps_p10[b] for b in bone_names]))
    contact_report = {
        "method": "classroom-readable slender hand proportion sequential Gauss-Seidel cylindrical-arc tangency solver + 3D volumetric nails",
        "target": "outer cylindrical wire envelope (r = coilRadius + wireRadius = 0.568) + dual-winding 3D wire verification",
        "units": "scene units",
        "fingerLengthScales": finger_len_scales,
        "palmTiltDegrees": PALM_TILT_DEG,
        "patchEnvelopeClearanceP10": gaps_p10,
        "patchEnvelopeClearanceStats": patch_stats,
        "jointAnglesDegrees": solved_angles,
        "cylindricalEnvelopeMinClearance": cyl_min_near,
        "allCasesWireClearanceMin": final_min_r,
        "penetratingVertexCount": final_pen,
        "acceptance": {
            "maxPenetratingVertices": 0,
            "maxPhalanxPadP10Clearance": 0.045,
            "maxMeanPhalanxPadP10Clearance": 0.022,
            "observedMaxPhalanxPadP10Clearance": max_phalanx_p10,
            "observedMeanPhalanxPadP10Clearance": mean_phalanx_p10,
            "observedMinPhalanxPadClearance": min_phalanx_min,
        },
        "status": "VERIFIED",
    }
    if (
        final_pen != 0
        or final_min_r < -0.0005
        or cyl_min_near < -0.0005
        or max_phalanx_p10 > 0.045
        or mean_phalanx_p10 > 0.022
    ):
        contact_report["status"] = "BLOCKED"
        (OUT_DIR / "hand-contact-verification.json").write_text(
            json.dumps(contact_report, indent=2) + "\n", encoding="utf-8"
        )
        raise RuntimeError(
            f"Hand contact verification failed: pen={final_pen}, minWireClear={final_min_r:.5f}, "
            f"cylMin={cyl_min_near:.5f}, maxPadP10={max_phalanx_p10:.5f}"
        )
    (OUT_DIR / "hand-contact-verification.json").write_text(
        json.dumps(contact_report, indent=2) + "\n", encoding="utf-8"
    )
    print("[HAND_CONTACT] VERIFIED: " + json.dumps({
        "cylMin": round(cyl_min_near, 5),
        "wireMinAllCases": round(final_min_r, 5),
        "maxPadP10": round(max_phalanx_p10, 5),
        "palmPadP10": round(gaps_p10["palm_pad"], 5),
    }), flush=True)

    print(f"[SOLENOID_AMPERE_3D] Skin verts={len(baked_mesh.vertices)}, 3D Nail verts={len(nails_obj.data.vertices)}, min_clear={final_min_r:.4f}")
    for fn_log in ("finger1-3.R", "finger2-3.R", "finger3-3.R", "finger4-3.R", "finger5-3.R"):
        print(f"  tip {fn_log}: {tuple(round(c, 3) for c in joint_tails[fn_log])}")

    # Bake 2048x2048 chromophore Albedo + 1024x1024 ORM/Normal + 512x512 raytraced Translucency/SSS map!
    albedo_path, orm_path, normal_path, sss_path = bake_anatomical_skin_textures(
        baked_obj,
        nails_obj,
        joints,
        joint_tails,
        bone_dorsal_dirs,
    )
    for attr in list(baked_obj.data.color_attributes):
        baked_obj.data.color_attributes.remove(attr)

    mat_skin = make_realistic_skin_material(
        "RightHand_Skin_Mat",
        albedo_path,
        orm_path,
        normal_path,
        sss_path=sss_path,
        is_nail=False,
    )
    baked_obj.data.materials.clear()
    baked_obj.data.materials.append(mat_skin)
    bpy.context.view_layer.update()

    # Sleek dorsal direction lines starting at each finger root (MCP knuckle crest) and terminating
    # cleanly inside the distal arrowhead whose tip is anchored right at the center of each 3D fingernail!
    finger_specs = [
        ("Index", 2, 0.00, ["finger2-1.R", "finger2-2.R", "finger2-3.R"]),
        ("Middle", 3, 0.02, ["finger3-1.R", "finger3-2.R", "finger3-3.R"]),
        ("Ring", 4, 0.04, ["finger4-1.R", "finger4-2.R", "finger4-3.R"]),
        ("Little", 5, 0.06, ["finger5-1.R", "finger5-2.R", "finger5-3.R"]),
    ]

    def snap_dorsal_surface(
        p_three: Vector,
        dorsal_hint: Vector,
        lift: float = 0.015,
        fallback_r: float = 0.14,
    ) -> tuple[Vector, Vector, float]:
        out_three = dorsal_hint.normalized()
        probe_dist = 0.36
        start_three = p_three + out_three * probe_dist
        start_bl = to_blender(*start_three)
        dir_bl = (to_blender(*p_three) - start_bl).normalized()
        best_proj = -1e9
        best_pt: Vector | None = None
        best_nrm: Vector = out_three
        # Bounded raycast (`distance = probe_dist + 0.03 = 0.39`) accepts the full dorsal knuckle/phalanx
        # thickness (`proj` up to +0.34) while stopping 0.03 past the bone axis so a ray can NEVER
        # shoot across the solenoid onto the palm or wrist!
        for target_obj in (baked_obj, nails_obj):
            hit, loc_bl, nrm_bl, _ = target_obj.ray_cast(start_bl, dir_bl, distance=probe_dist + 0.03)
            if hit:
                hit_three = to_three(loc_bl)
                proj = (hit_three - p_three).dot(out_three)
                if -0.03 <= proj <= 0.34 and proj > best_proj:
                    best_proj = proj
                    best_pt = hit_three
                    hn = to_three(nrm_bl).normalized()
                    best_nrm = hn if hn.dot(out_three) >= 0.0 else out_three
        if best_pt is not None:
            return best_pt + best_nrm * lift, best_nrm, max(0.03, best_proj)
        return p_three + out_three * (fallback_r + lift), out_three, fallback_r

    for fname, f_idx, root_frac, chain in finger_specs:
        if not all(b in joints for b in chain) or chain[-1] not in joint_tails or f_idx not in nail_center_anchors:
            continue
        nail_c, nail_fwd, nail_nrm = nail_center_anchors[f_idx]
        distal_arrow_len = 0.096 if fname == "Little" else 0.110
        distal_arrow_wid = 0.078 if fname == "Little" else 0.088

        # Proximal end aligned cleanly across all 4 anatomical MCP finger roots;
        # Distal end terminates cleanly inside the distal arrowhead body (ZERO tail protruding past the arrow!)
        p_start = joints[chain[0]].lerp(joints[chain[1]], root_frac)
        p_pip = joints[chain[1]]
        p_dip = joints[chain[2]]
        d_dip = bone_dorsal_dirs.get(chain[2], Vector((0.0, 1.0, 0.0))).normalized()
        p_end_inside_arrow = nail_c - nail_fwd * (distal_arrow_len * 0.50)

        ctrl_pts = [p_start, p_pip, p_dip, p_end_inside_arrow]
        d_hints = [
            bone_dorsal_dirs.get(chain[0], Vector((0.0, 1.0, 0.0))),
            bone_dorsal_dirs.get(chain[1], Vector((0.0, 1.0, 0.0))),
            d_dip,
            nail_nrm,
        ]

        dense_pts: list[tuple[float, float, float]] = []
        last_r = 0.14
        for seg_i in range(3):
            p0, p1 = ctrl_pts[seg_i], ctrl_pts[seg_i + 1]
            n0, n1 = d_hints[seg_i], d_hints[seg_i + 1]
            sub_n = 10 if seg_i == 2 else 12
            for k in range(sub_n):
                t = k / sub_n
                n_probe = n0.lerp(n1, t).normalized()
                sp, _, last_r = snap_dorsal_surface(p0.lerp(p1, t), n_probe, lift=0.016, fallback_r=last_r)
                dense_pts.append((sp.x, sp.y, sp.z))
        # Final sample tucked right inside the solid distal arrowhead center plane (zero protrusion!)
        sp_end = (nail_c + nail_nrm * 0.017) - nail_fwd * (distal_arrow_len * 0.46)
        dense_pts.append((sp_end.x, sp_end.y, sp_end.z))

        radii_pts = [(0.012, 0.016) for _ in dense_pts]
        if len(radii_pts) >= 3:
            radii_pts[-2] = (0.009, 0.012)
            radii_pts[-1] = (0.006, 0.008)

        bm_track = build_lofted_tube_bmesh(
            dense_pts,
            radii_pts,
            radial_segs=10,
            cap_start=True,
            cap_end=True,
            up_hint=Vector((1.0, 0.0, 0.0)),
        )
        link_mesh_object(f"Hand_DorsalTrack_{fname}", bm_track, [mat_arrow], arrows_group, smooth_angle=45.0)

        # Proximal & middle phalanx arrowheads
        for seg_i, frac in ((0, 0.62), (1, 0.62)):
            n_seg = d_hints[seg_i].lerp(d_hints[seg_i + 1], frac)
            p_a = ctrl_pts[seg_i].lerp(ctrl_pts[seg_i + 1], max(0.0, frac - 0.18))
            p_b = ctrl_pts[seg_i].lerp(ctrl_pts[seg_i + 1], min(1.0, frac + 0.12))
            pa_s, _, r_a = snap_dorsal_surface(p_a, n_seg, lift=0.018)
            pb_s, _, _ = snap_dorsal_surface(p_b, n_seg, lift=0.018, fallback_r=r_a)
            dir_v = (pb_s - pa_s).normalized()
            tip_p, tip_n, _ = snap_dorsal_surface(ctrl_pts[seg_i].lerp(ctrl_pts[seg_i + 1], frac), n_seg, lift=0.018, fallback_r=r_a)
            build_arrow_head_mesh(
                f"Hand_DorsalArrow_{fname}_{seg_i + 1}",
                tip_three=(tip_p.x, tip_p.y, tip_p.z),
                dir_three=(dir_v.x, dir_v.y, dir_v.z),
                normal_three=(tip_n.x, tip_n.y, tip_n.z),
                length=0.125,
                width=0.098,
                thickness=0.018,
                material=mat_arrow,
                parent=arrows_group,
            )

        # Distal phalanx arrowhead: tip anchored directly at the visual center of each 3D fingernail!
        tip_distal = nail_c + nail_nrm * 0.017
        build_arrow_head_mesh(
            f"Hand_DorsalArrow_{fname}_3",
            tip_three=(tip_distal.x, tip_distal.y, tip_distal.z),
            dir_three=(nail_fwd.x, nail_fwd.y, nail_fwd.z),
            normal_three=(nail_nrm.x, nail_nrm.y, nail_nrm.z),
            length=distal_arrow_len,
            width=distal_arrow_wid,
            thickness=0.018,
            material=mat_arrow,
            parent=arrows_group,
        )

    return hand_group


def _build_lathe_y(
    name: str,
    profile_yr: list[tuple[float, float]],
    material: bpy.types.Material,
    parent: bpy.types.Object,
    segs: int = 48,
    cap_bottom: bool = True,
    cap_top: bool = True,
    smooth_angle: float = 34.0,
) -> bpy.types.Object:
    bm = bmesh.new()
    rings = [
        [
            bm.verts.new(to_blender(pr * math.cos(math.tau * s / segs), py, pr * math.sin(math.tau * s / segs)))
            for s in range(segs)
        ]
        for py, pr in profile_yr
    ]
    for i in range(len(profile_yr) - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][sn], rings[i + 1][sn], rings[i + 1][s]))
    if cap_bottom and profile_yr[0][1] > 1e-4:
        c0 = bm.verts.new(to_blender(0.0, profile_yr[0][0], 0.0))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c0, rings[0][sn], rings[0][s]))
    if cap_top and profile_yr[-1][1] > 1e-4:
        c1 = bm.verts.new(to_blender(0.0, profile_yr[-1][0], 0.0))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((c1, rings[-1][s], rings[-1][sn]))
    return link_mesh_object(name, bm, [material], parent, smooth_angle=smooth_angle)


def build_compass(
    root: bpy.types.Object,
    mat_brass: bpy.types.Material,
    mat_steel: bpy.types.Material,
    mat_bakelite: bpy.types.Material,
    mat_north: bpy.types.Material,
    mat_south: bpy.types.Material,
    mat_dial: bpy.types.Material,
    mat_jewel: bpy.types.Material,
) -> bpy.types.Object:
    compass_group = make_empty("Compass_Assembly", root)
    needle_group = make_empty("Compass_Needle_Pivot", compass_group)

    # Faceted double-bevel precision magnetic needle perched cleanly above the low-rim dial
    # so N/S polarity remains 100% legible even on the elevated top compass from front view
    def create_needle_half(name: str, x_sign: float, mat: bpy.types.Material) -> None:
        bm = bmesh.new()
        y0 = 0.020
        v_tip = bm.verts.new(to_blender(x_sign * 0.315, y0, 0.0))
        v_mid_top = bm.verts.new(to_blender(x_sign * 0.085, y0 + 0.036, 0.0))
        v_mid_bot = bm.verts.new(to_blender(x_sign * 0.085, y0 - 0.022, 0.0))
        v_mid_f = bm.verts.new(to_blender(x_sign * 0.085, y0 + 0.004, 0.058))
        v_mid_b = bm.verts.new(to_blender(x_sign * 0.085, y0 + 0.004, -0.058))
        v_root_top = bm.verts.new(to_blender(0.0, y0 + 0.042, 0.0))
        v_root_bot = bm.verts.new(to_blender(0.0, y0 - 0.025, 0.0))
        v_root_f = bm.verts.new(to_blender(0.0, y0 + 0.004, 0.070))
        v_root_b = bm.verts.new(to_blender(0.0, y0 + 0.004, -0.070))
        if x_sign > 0:
            bm.faces.new((v_tip, v_mid_top, v_mid_f))
            bm.faces.new((v_tip, v_mid_f, v_mid_bot))
            bm.faces.new((v_tip, v_mid_bot, v_mid_b))
            bm.faces.new((v_tip, v_mid_b, v_mid_top))
            bm.faces.new((v_mid_top, v_root_top, v_root_f, v_mid_f))
            bm.faces.new((v_mid_f, v_root_f, v_root_bot, v_mid_bot))
            bm.faces.new((v_mid_bot, v_root_bot, v_root_b, v_mid_b))
            bm.faces.new((v_mid_b, v_root_b, v_root_top, v_mid_top))
        else:
            bm.faces.new((v_tip, v_mid_f, v_mid_top))
            bm.faces.new((v_tip, v_mid_bot, v_mid_f))
            bm.faces.new((v_tip, v_mid_b, v_mid_bot))
            bm.faces.new((v_tip, v_mid_top, v_mid_b))
            bm.faces.new((v_mid_f, v_root_f, v_root_top, v_mid_top))
            bm.faces.new((v_mid_bot, v_root_bot, v_root_f, v_mid_f))
            bm.faces.new((v_mid_b, v_root_b, v_root_bot, v_mid_bot))
            bm.faces.new((v_mid_top, v_root_top, v_root_b, v_mid_b))
        link_mesh_object(name, bm, [mat], needle_group, smooth_angle=18.0)

    create_needle_half("Compass_Needle_N", +1.0, mat_north)
    create_needle_half("Compass_Needle_S", -1.0, mat_south)

    # Brass needle hub collar + ruby jewel pivot cap
    _build_lathe_y(
        "Compass_Pivot_Collar",
        [(-0.042, 0.036), (-0.012, 0.044), (0.040, 0.052), (0.056, 0.040), (0.064, 0.028)],
        mat_brass,
        compass_group,
        segs=32,
        smooth_angle=35.0,
    )
    bm_cap = bmesh.new()
    bmesh.ops.create_uvsphere(bm_cap, u_segments=24, v_segments=14, radius=0.030)
    bmesh.ops.translate(bm_cap, vec=to_blender(0.0, 0.062, 0.0), verts=bm_cap.verts)
    link_mesh_object("Compass_Pivot_Cap", bm_cap, [mat_jewel], compass_group, smooth_angle=52.0)

    # Low-profile open-rim machined brass compass bezel (keeps needle 100% visible from low angles)
    _build_lathe_y(
        "Compass_Housing_Ring",
        [
            (-0.088, 0.28),
            (-0.082, 0.365),
            (-0.066, 0.390),
            (-0.022, 0.390),
            (-0.008, 0.374),
            (-0.008, 0.354),
            (-0.022, 0.344),
            (-0.056, 0.344),
            (-0.062, 0.332),
        ],
        mat_brass,
        compass_group,
        segs=56,
        cap_bottom=True,
        cap_top=False,
        smooth_angle=30.0,
    )

    # High-contrast enamel compass dial disc with planar UV mapping
    bm_dial = bmesh.new()
    segs_d = 56
    r_dial = 0.342
    y_dial = -0.048
    c_dial = bm_dial.verts.new(to_blender(0.0, y_dial, 0.0))
    ring_d = [
        bm_dial.verts.new(to_blender(r_dial * math.cos(math.tau * s / segs_d), y_dial, r_dial * math.sin(math.tau * s / segs_d)))
        for s in range(segs_d)
    ]
    uv_d = bm_dial.loops.layers.uv.new("UVMap")
    for s in range(segs_d):
        sn = (s + 1) % segs_d
        f = bm_dial.faces.new((c_dial, ring_d[sn], ring_d[s]))
        for loop in f.loops:
            v3 = to_three(loop.vert.co)
            loop[uv_d].uv = (0.5 + (v3.x / r_dial) * 0.48, 0.5 + (v3.z / r_dial) * 0.48)
    bmesh.ops.recalc_face_normals(bm_dial, faces=bm_dial.faces)
    mesh_dial = bpy.data.meshes.new("Compass_Dial_Face")
    bm_dial.to_mesh(mesh_dial)
    bm_dial.free()
    for poly in mesh_dial.polygons:
        poly.use_smooth = True
    dial_obj = bpy.data.objects.new("Compass_Dial_Face", mesh_dial)
    bpy.context.scene.collection.objects.link(dial_obj)
    dial_obj.data.materials.append(mat_dial)
    dial_obj.parent = compass_group

    # Stepped laboratory pedestal: brushed steel stem + brass collar + weighted bakelite foot
    _build_lathe_y(
        "Compass_Pedestal_Stem",
        [(-0.22, 0.048), (-0.19, 0.038), (-0.095, 0.038), (-0.084, 0.068)],
        mat_steel,
        compass_group,
        segs=32,
        smooth_angle=35.0,
    )
    _build_lathe_y(
        "Compass_Pedestal_BrassCollar",
        [(-0.232, 0.115), (-0.214, 0.115), (-0.204, 0.072), (-0.194, 0.056)],
        mat_brass,
        compass_group,
        segs=36,
        smooth_angle=32.0,
    )
    _build_lathe_y(
        "Compass_Pedestal",
        [(-0.275, 0.215), (-0.264, 0.224), (-0.244, 0.216), (-0.232, 0.165), (-0.226, 0.118)],
        mat_bakelite,
        compass_group,
        segs=44,
        smooth_angle=32.0,
    )

    return compass_group


def build_solenoid_ampere() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    reset_scene()
    bpy.context.scene.view_settings.view_transform = "AgX"

    proc_tex = bake_apparatus_procedural_textures()

    mat_brass = create_principled_material(bpy, "brass")
    mat_steel = create_principled_material(bpy, "steel-rod")
    mat_bakelite = create_principled_material(bpy, "bakelite")
    mat_north = create_principled_material(bpy, "magnet-north")
    mat_south = create_principled_material(bpy, "magnet-south")

    mat_iron = _make_textured_pbr_material(
        "Solenoid_SoftIron_Mat",
        albedo_path=proc_tex["iron_albedo"],
        orm_path=proc_tex["iron_orm"],
        coat_weight=0.06,
        coat_roughness=0.28,
    )
    mat_bobbin = _make_textured_pbr_material(
        "Solenoid_Bobbin_Mat",
        albedo_path=proc_tex["bobbin_albedo"],
        orm_path=proc_tex["bobbin_orm"],
        coat_weight=0.18,
        coat_roughness=0.26,
    )
    mat_dial = _make_textured_pbr_material(
        "Compass_Dial_Mat",
        albedo_path=proc_tex["compass_dial"],
        metallic=0.05,
        roughness=0.34,
        coat_weight=0.45,
        coat_roughness=0.12,
    )
    mat_jewel = make_custom_material(
        "Compass_Jewel_Mat",
        base_color=(0.72, 0.08, 0.12, 1.0),
        metallic=0.15,
        roughness=0.14,
        coat_weight=0.85,
        coat_roughness=0.06,
    )
    mat_arrow = make_custom_material(
        "RightHand_Arrow_Mat",
        base_color=(0.94, 0.04, 0.08, 1.0),
        metallic=0.02,
        roughness=0.22,
        coat_weight=0.35,
        coat_roughness=0.14,
        emission_color=(1.0, 0.08, 0.12, 1.0),
        emission_strength=0.95,
    )
    mat_plaque = make_plaque_material("SolenoidAmpere_Plaque_Mat", PLAQUE_PATH)

    root = make_empty("SolenoidAmpere_Root")
    build_solenoid_bobbin(root, mat_bobbin, mat_bakelite, mat_brass, mat_plaque)
    build_iron_core(root, mat_iron, mat_steel, mat_brass)
    build_real_right_hand(root, mat_arrow)
    build_compass(root, mat_brass, mat_steel, mat_bakelite, mat_north, mat_south, mat_dial, mat_jewel)

    attribution = json.loads((ROOT / "src" / "design" / "attribution.json").read_text(encoding="utf-8"))
    asset_copyright = attribution["licenses"]["assetCopyright"]

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_copyright=asset_copyright,
    )

    source_manifest = {
        "schemaVersion": "1.0",
        "sceneId": "electricity.solenoid-ampere",
        "copyright": asset_copyright,
        "thirdPartyAssets": [
            {
                "name": "MakeHuman / MPFB2 Anatomical Human Base Mesh (Right Hand + Forearm + Default Rig/Weights)",
                "source": "makehumancommunity/mpfb2 (src/mpfb/data/3dobjs/base.obj, rig.default.json, weights.default.json)",
                "license": "CC0-1.0"
            }
        ],
        "attributionMaterials": [
            "SolenoidAmpere_Plaque_Mat",
            "RightHand_Skin_Mat",
            "RightHand_Nail_Mat",
            "RightHand_Arrow_Mat",
        ],
        "nameplateSources": ["assets/nameplates/magnetic-field-plaque.png"],
        "glb": "assets/models/solenoid-ampere/solenoid-ampere.glb",
        "blend": "assets/models/solenoid-ampere/solenoid-ampere.blend",
        "blenderVersion": ".".join(str(x) for x in bpy.app.version),
        "coordinateSystem": "threejs-y-up (X=right, Y=up, Z=front)",
        "coreRadius": CORE_RADIUS,
        "coreHalfLength": CORE_HALF_LEN,
        "ironCoreRadius": IRON_CORE_RADIUS,
        "ironCoreHalfLength": round(CORE_HALF_LEN + 0.05, 4),
        "coilRadius": COIL_RADIUS,
        "wireRadius": WIRE_RADIUS,
        "stableNodeNames": {
            "root": "SolenoidAmpere_Root",
            "bobbinAssembly": "SolenoidBobbin_Assembly",
            "ironCoreAssembly": "IronCore_Assembly",
            "rightHandAssembly": "RightHand_Assembly",
            "rightHandSkinGroup": "RightHand_Skin_Group",
            "rightHandSkinMesh": "RightHand_Anatomical_Mesh",
            "rightHandNailsMesh": "RightHand_Nails_Mesh",
            "handFingerArrowsGroup": "Hand_FingerArrows_Group",
            "compassAssembly": "Compass_Assembly",
            "compassNeedlePivot": "Compass_Needle_Pivot",
        },
    }
    SOURCE_PATH.write_text(json.dumps(source_manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[SOLENOID_AMPERE_3D] Exported {GLB_PATH} ({GLB_PATH.stat().st_size} bytes)")


if __name__ == "__main__":
    build_solenoid_ampere()
