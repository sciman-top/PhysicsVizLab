#!/usr/bin/env python3
"""Blender 4.5 LTS parametric precision optical-bench hardware kit builder.

Builds `assets/models/convex-lens/convex-lens-bench.glb` (1 unit = 1 cm matching
`src/render/optics/opticalBenchBuilder.ts` directly) containing CNC-beveled,
photographic-grade optical apparatus components:
  - Bench_EndPedestal_L / Bench_EndPedestal_R: Flared gunmetal A-frame pedestals
    with chamfered brushed caps, rubber feet & subtle etched nameplate
  - Bench_Carriage_Template: Chamfered CNC aluminum rail saddle, stepped collar
    boss, threaded brass spindle & 24-flute diamond-knurled locking handwheel
  - Bench_LensMount_Template: Precision matte-black anodized optical barrel with
    stepped retaining bezel, knurled top set screw & flared lower stem boss
  - Bench_CandleSaucer_Template: Lathe-turned brass drip dish with rolled rim
  - Bench_CandleTopCap_Template: Sculpted paraffin wax top with concave melt pool
    and subtle frozen wax drips
  - Bench_ScreenClamp_Template: Chamfered spring clamp jaw with brass thumbscrew

All materials are sourced from `src/design/physicalMaterials.json` via
`tools/blender/pbr_materials.py`, and copyright metadata is read from
`src/design/attribution.json` (ADR-057 / ADR-059).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import create_principled_material  # noqa: E402

ATTR_PATH = REPO_ROOT / "src" / "design" / "attribution.json"
PLAQUE_PATH = REPO_ROOT / "assets" / "nameplates" / "convex-lens-bench-plaque.png"
OUT_DIR = REPO_ROOT / "assets" / "models" / "convex-lens"
OUT_GLB = OUT_DIR / "convex-lens-bench.glb"
OUT_BLEND = OUT_DIR / "convex-lens-bench.blend"
OUT_SOURCE = OUT_DIR / "convex-lens-bench.source.json"


def load_copyright_string() -> str:
    data = json.loads(ATTR_PATH.read_text(encoding="utf-8"))
    return str(data["licenses"]["assetCopyright"])


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.view_settings.view_transform = "AgX"


def ensure_box_uv(mesh: bpy.types.Mesh, scale: float = 0.22) -> None:
    if not mesh.polygons:
        return
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        nx, ny, nz = abs(poly.normal.x), abs(poly.normal.y), abs(poly.normal.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if nx >= ny and nx >= nz:
                u, w = v.y * scale + 0.5, v.z * scale + 0.5
            elif ny >= nx and ny >= nz:
                u, w = v.x * scale + 0.5, v.z * scale + 0.5
            else:
                u, w = v.x * scale + 0.5, v.y * scale + 0.5
            # Keep UVs unclamped so RepeatWrapping tiles smoothly with non-zero derivatives everywhere
            uv_layer[li].uv = (u, w)


def ensure_cylindrical_uv(mesh: bpy.types.Mesh, axis: str = "Z", scale: float = 0.35) -> None:
    """Continuous cylindrical UV mapping for lathed/turned parts (eliminates box-UV seams on curved cylinders)."""
    if not mesh.polygons:
        return
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        # Compute polygon centroid angle to avoid 0/1 wrap discontinuity across the seam triangle
        cx = sum(mesh.vertices[mesh.loops[li].vertex_index].co.x for li in poly.loop_indices) / len(poly.loop_indices)
        cy = sum(mesh.vertices[mesh.loops[li].vertex_index].co.y for li in poly.loop_indices) / len(poly.loop_indices)
        cz = sum(mesh.vertices[mesh.loops[li].vertex_index].co.z for li in poly.loop_indices) / len(poly.loop_indices)
        ref_ang = math.atan2(cy, cx) if axis == "Z" else math.atan2(cz, cy)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if axis == "Z":
                ang = math.atan2(v.y, v.x)
                axial = v.z
            else:
                ang = math.atan2(v.z, v.y)
                axial = v.x
            delta = ang - ref_ang
            if delta > math.pi:
                ang -= 2.0 * math.pi
            elif delta < -math.pi:
                ang += 2.0 * math.pi
            u = (ang / (2.0 * math.pi) + 0.5) * 2.0
            w = axial * scale + 0.5
            uv_layer[li].uv = (u, w)


def finalize_bmesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    material: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    bevel_width: float = 0.0,
    bevel_segments: int = 2,
    smooth: bool = True,
    split_angle_deg: float = 38.0,
    uv_mode: str = "box",
) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel_width > 0.0:
        sharp_edges = [
            e
            for e in bm.edges
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(32.0)
        ]
        if sharp_edges:
            bmesh.ops.bevel(
                bm,
                geom=sharp_edges,
                offset=bevel_width,
                segments=bevel_segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Split sharp edges so flat caps never pollute curved cylinder shading
    if smooth and split_angle_deg > 0.0:
        split_edges = [
            e
            for e in bm.edges
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(split_angle_deg)
        ]
        if split_edges:
            bmesh.ops.split_edges(bm, edges=split_edges)

    # Triangulate only n-gon faces (> 4 verts) for clean glTF export
    ngons = [f for f in bm.faces if len(f.verts) > 4]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons)

    mesh = bpy.data.meshes.new(f"{name}_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    flags = [bool(smooth) for _ in mesh.polygons]
    mesh.polygons.foreach_set("use_smooth", flags)
    mesh.materials.append(material)
    if uv_mode == "cyl_z":
        ensure_cylindrical_uv(mesh, axis="Z")
    elif uv_mode == "cyl_x":
        ensure_cylindrical_uv(mesh, axis="X")
    else:
        ensure_box_uv(mesh)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_lathe_bmesh(
    profile_rz: list[tuple[float, float]],
    segments: int = 40,
    axis: str = "Z",
    close_loop: bool = False,
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    n_pts = len(profile_rz)
    for r, z in profile_rz:
        ring: list[bmesh.types.BMVert] = []
        r_safe = max(0.0005, r)
        for s in range(segments):
            ang = (s / segments) * 2.0 * math.pi
            ca = math.cos(ang)
            sa = math.sin(ang)
            if axis == "Z":
                co = Vector((r_safe * ca, r_safe * sa, z))
            else:
                # Revolution around X axis (used for optical lens barrel & locking knobs)
                co = Vector((z, r_safe * ca, r_safe * sa))
            ring.append(bm.verts.new(co))
        rings.append(ring)

    ring_pairs = list(range(n_pts - 1))
    if close_loop and n_pts >= 3:
        ring_pairs.append(n_pts - 1)

    for i in ring_pairs:
        r0 = rings[i]
        r1 = rings[(i + 1) % n_pts]
        for s in range(segments):
            s_next = (s + 1) % segments
            try:
                bm.faces.new((r0[s], r0[s_next], r1[s_next], r1[s]))
            except ValueError:
                pass
    return bm


def make_box_bmesh(
    sx: float,
    sy: float,
    sz: float,
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    mat = Matrix.Translation(Vector(center)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    return bm


def make_cylinder_bmesh(
    radius_bottom: float,
    radius_top: float,
    depth: float,
    segments: int = 32,
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
    rot_y: float = 0.0,
) -> bmesh.types.BMesh:
    bm = bmesh.new()
    mat = Matrix.Translation(Vector(center)) @ Matrix.Rotation(rot_y, 4, "Y")
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius_bottom,
        radius2=radius_top,
        depth=depth,
        matrix=mat,
    )
    return bm


def create_knurled_handwheel_bmesh(
    radius: float,
    length: float,
    flutes: int = 24,
    flute_depth: float = 0.042,
    center_x: float = 0.0,
    center_z: float = 0.0,
) -> bmesh.types.BMesh:
    """Builds a precision 24-flute knurled optical locking handwheel revolving around X."""
    bm = bmesh.new()
    n_ang = flutes * 2
    half_l = length * 0.5
    chamfer = min(0.08, length * 0.14)
    # Axial stations along X: left cap -> chamfer -> knurl start -> knurl end -> chamfer -> right cap
    stations = [
        (-half_l, radius - chamfer * 1.1, False),
        (-half_l + chamfer, radius, True),
        (half_l - chamfer, radius, True),
        (half_l, radius - chamfer * 1.1, False),
    ]
    rings: list[list[bmesh.types.BMVert]] = []
    for x_off, r_base, knurled in stations:
        ring = []
        for k in range(n_ang):
            ang = (k / n_ang) * 2.0 * math.pi
            r = r_base - (flute_depth if (knurled and k % 2 == 1) else 0.0)
            ring.append(bm.verts.new(Vector((center_x + x_off, r * math.cos(ang), center_z + r * math.sin(ang)))))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n_ang):
            kn = (k + 1) % n_ang
            bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

    # End caps with central hub vertex for clean triangle fans
    left_c = bm.verts.new(Vector((center_x - half_l, 0.0, center_z)))
    right_c = bm.verts.new(Vector((center_x + half_l, 0.0, center_z)))
    for k in range(n_ang):
        kn = (k + 1) % n_ang
        bm.faces.new((left_c, rings[0][kn], rings[0][k]))
        bm.faces.new((right_c, rings[-1][k], rings[-1][kn]))

    return bm


def make_custom_materials() -> dict[str, bpy.types.Material]:
    mats = {
        "steel": create_principled_material(bpy, "steel-rod", blender_name="Bench_BrushedAluminum"),
        "brass": create_principled_material(bpy, "brass", blender_name="Bench_MachinedBrass"),
        "cast_iron": create_principled_material(bpy, "cast-iron", blender_name="Bench_GunmetalCastIron"),
        "bakelite": create_principled_material(bpy, "anodized-black", blender_name="Bench_AnodizedBlack"),
        "wax": create_principled_material(bpy, "paraffin-wax", blender_name="Bench_ParaffinWax"),
    }

    # Satin CNC titanium-aluminum saddle finish (keep slight satin lift for dark-studio legibility)
    alum = mats["steel"]
    bsdf_a = next((n for n in alum.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf_a:
        bsdf_a.inputs["Base Color"].default_value = (0.68, 0.74, 0.81, 1.0)
        bsdf_a.inputs["Metallic"].default_value = 0.88
        bsdf_a.inputs["Roughness"].default_value = 0.22

    # Rubber anti-slip pedestal foot pad
    rubber = bpy.data.materials.new(name="Bench_RubberFoot")
    rubber.use_nodes = True
    r_bsdf = next((n for n in rubber.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if r_bsdf:
        r_bsdf.inputs["Base Color"].default_value = (0.015, 0.018, 0.022, 1.0)
        r_bsdf.inputs["Metallic"].default_value = 0.0
        r_bsdf.inputs["Roughness"].default_value = 0.86
    mats["rubber"] = rubber

    # Anodized maker attribution plaque material (fail-closed if missing)
    if not PLAQUE_PATH.exists():
        raise FileNotFoundError(f"Missing required optical bench nameplate texture: {PLAQUE_PATH}")
    plaque = bpy.data.materials.new(name="Bench_AttributionPlaque_Mat")
    plaque.use_nodes = True
    p_nt = plaque.node_tree
    p_bsdf = next((n for n in p_nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if p_bsdf:
        p_img_node = p_nt.nodes.new("ShaderNodeTexImage")
        p_img = bpy.data.images.load(str(PLAQUE_PATH), check_existing=True)
        p_img.colorspace_settings.name = "sRGB"
        p_img_node.image = p_img
        p_nt.links.new(p_img_node.outputs["Color"], p_bsdf.inputs["Base Color"])
        p_bsdf.inputs["Metallic"].default_value = 0.35
        p_bsdf.inputs["Roughness"].default_value = 0.38
    mats["plaque"] = plaque

    return mats


def create_empty(name: str) -> bpy.types.Object:
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_end_pedestal(name: str, mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Flared CNC-chamfered optical bench end pedestal (local Z=0 aligns with BENCH_RAIL_TOP_Y)."""
    root = create_empty(name)

    # Main upper cast gunmetal housing block
    bm_block = make_box_bmesh(2.65, 2.55, 3.25, center=(0.0, 0.0, -1.15))
    finalize_bmesh_object(f"{name}_Block", bm_block, mats["cast_iron"], parent=root, bevel_width=0.14, bevel_segments=2)

    # Brushed satin aluminum top cap with stepped chamfer
    bm_cap = make_box_bmesh(2.74, 2.66, 0.36, center=(0.0, 0.0, 0.56))
    finalize_bmesh_object(f"{name}_TopCap", bm_cap, mats["steel"], parent=root, bevel_width=0.07, bevel_segments=2)

    # Flared A-frame legs descending cleanly to tabletop (Z = -4.4)
    for side_y in (-1.0, 1.0):
        bm_leg = bmesh.new()
        mat = (
            Matrix.Translation(Vector((0.0, side_y * 1.72, -3.05)))
            @ Matrix.Rotation(side_y * 0.24, 4, "X")
            @ Matrix.Diagonal((2.2, 1.12, 3.15, 1.0))
        )
        bmesh.ops.create_cube(bm_leg, size=1.0, matrix=mat)
        finalize_bmesh_object(
            f"{name}_Leg_{'F' if side_y < 0 else 'B'}",
            bm_leg,
            mats["cast_iron"],
            parent=root,
            bevel_width=0.10,
            bevel_segments=2,
        )

        # Levelled rubber anti-slip foot pad flush on tabletop (Z = -4.38)
        bm_foot = make_cylinder_bmesh(0.78, 0.72, 0.24, segments=24, center=(0.0, side_y * 2.18, -4.28))
        finalize_bmesh_object(
            f"{name}_Foot_{'F' if side_y < 0 else 'B'}",
            bm_foot,
            mats["rubber"],
            parent=root,
            bevel_width=0.04,
            bevel_segments=1,
        )

    # Machined brass side alignment bolt
    bm_bolt = make_cylinder_bmesh(0.22, 0.22, 0.45, segments=16, center=(0.0, -1.34, -0.95), rot_y=0.0)
    bmesh.ops.rotate(bm_bolt, verts=bm_bolt.verts, cent=Vector((0.0, -1.34, -0.95)), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"))
    finalize_bmesh_object(f"{name}_TrimBolt", bm_bolt, mats["brass"], parent=root, bevel_width=0.03, bevel_segments=1)

    # Twin precision stainless dowel pins flanking the top cap
    for side_y in (-0.82, 0.82):
        bm_pin = make_cylinder_bmesh(0.11, 0.11, 0.22, segments=16, center=(0.0, side_y, 0.78))
        finalize_bmesh_object(
            f"{name}_TopPin_{'F' if side_y < 0 else 'B'}",
            bm_pin,
            mats["brass"],
            parent=root,
            bevel_width=0.02,
            bevel_segments=1,
        )

    # Flush front-facing etched maker nameplate (Blender -Y = Three.js +Z)
    pw, ph, py, pz = 2.16, 0.27, -1.292, -1.68
    bm_plaque = bmesh.new()
    v0 = bm_plaque.verts.new(Vector((-pw * 0.5, py, pz - ph * 0.5)))
    v1 = bm_plaque.verts.new(Vector((pw * 0.5, py, pz - ph * 0.5)))
    v2 = bm_plaque.verts.new(Vector((pw * 0.5, py, pz + ph * 0.5)))
    v3 = bm_plaque.verts.new(Vector((-pw * 0.5, py, pz + ph * 0.5)))
    face = bm_plaque.faces.new((v0, v1, v2, v3))
    uv_layer = bm_plaque.loops.layers.uv.new("UVMap")
    for loop, uv in zip(face.loops, ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
        loop[uv_layer].uv = uv
    bmesh.ops.recalc_face_normals(bm_plaque, faces=bm_plaque.faces)
    plaque_mesh = bpy.data.meshes.new(f"{name}_Nameplate_Mesh")
    bm_plaque.to_mesh(plaque_mesh)
    bm_plaque.free()
    plaque_mesh.materials.append(mats["plaque"])
    plaque_obj = bpy.data.objects.new(f"{name}_Nameplate", plaque_mesh)
    bpy.context.scene.collection.objects.link(plaque_obj)
    plaque_obj.parent = root

    return root


def build_carriage_template(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Precision CNC aluminum rail saddle with knurled locking handwheel (Z=0 = BENCH_RAIL_TOP_Y)."""
    root = create_empty("Bench_Carriage_Template")

    # Chamfered saddle bridge straddling the mono-rail
    bm_bridge = make_box_bmesh(3.26, 2.38, 1.18, center=(0.0, 0.0, 0.36))
    finalize_bmesh_object("Carriage_Bridge", bm_bridge, mats["steel"], parent=root, bevel_width=0.11, bevel_segments=2)

    # Front vernier pointer nose (Blender -Y = Three.js +Z front face)
    bm_nose = make_box_bmesh(0.94, 0.46, 0.76, center=(0.0, -0.98, -0.14))
    finalize_bmesh_object("Carriage_VernierNose", bm_nose, mats["steel"], parent=root, bevel_width=0.05, bevel_segments=2)

    # Stepped cylindrical vertical post boss (ends cleanly at z = 2.50 so brass collar sits flush atop without overlap)
    boss_profile = [
        (0.84, 0.90),
        (0.84, 1.10),
        (0.76, 1.24),
        (0.73, 2.48),
        (0.70, 2.50),
        (0.30, 2.50),
    ]
    bm_boss = make_lathe_bmesh(boss_profile, segments=40, axis="Z")
    finalize_bmesh_object("Carriage_PostBoss", bm_boss, mats["steel"], parent=root, smooth=True, split_angle_deg=36.0, uv_mode="cyl_z")

    # Threaded brass locking spindle + machined hex collar
    bm_spindle = make_cylinder_bmesh(0.18, 0.18, 1.18, segments=20, center=(1.15, 0.0, 2.10), rot_y=math.pi * 0.5)
    finalize_bmesh_object("Carriage_BrassSpindle", bm_spindle, mats["brass"], parent=root, bevel_width=0.02, bevel_segments=1, uv_mode="cyl_x")

    bm_nut = make_cylinder_bmesh(0.32, 0.32, 0.22, segments=6, center=(0.82, 0.0, 2.10), rot_y=math.pi * 0.5)
    finalize_bmesh_object("Carriage_BrassNut", bm_nut, mats["brass"], parent=root, bevel_width=0.025, bevel_segments=1, uv_mode="cyl_x")

    # 24-flute diamond-knurled matte-black locking handwheel
    bm_knob = create_knurled_handwheel_bmesh(radius=0.64, length=0.84, flutes=24, flute_depth=0.045, center_x=1.96, center_z=2.10)
    finalize_bmesh_object("Carriage_KnurledKnob", bm_knob, mats["bakelite"], parent=root, smooth=True, split_angle_deg=32.0, uv_mode="cyl_x")

    # Brass center cap button on the outer end of the handwheel
    bm_cap = make_cylinder_bmesh(0.24, 0.22, 0.08, segments=20, center=(2.39, 0.0, 2.10), rot_y=math.pi * 0.5)
    finalize_bmesh_object("Carriage_KnobCap", bm_cap, mats["brass"], parent=root, bevel_width=0.02, bevel_segments=1, uv_mode="cyl_x")

    # Stepped brass calibration collar seated strictly atop post boss (z = 2.50..2.70, zero radial overlap) + twin brass side guide pins
    collar_profile = [
        (0.30, 2.50),
        (0.73, 2.50),
        (0.77, 2.53),
        (0.77, 2.66),
        (0.71, 2.70),
        (0.30, 2.70),
    ]
    bm_collar = make_lathe_bmesh(collar_profile, segments=40, axis="Z", close_loop=True)
    finalize_bmesh_object("Carriage_PostCollar", bm_collar, mats["brass"], parent=root, smooth=True, split_angle_deg=36.0, uv_mode="cyl_z")
    for sx in (-1.18, 1.18):
        bm_pin = make_cylinder_bmesh(0.12, 0.12, 0.24, segments=14, center=(sx, -1.21, 0.36), rot_y=0.0)
        bmesh.ops.rotate(bm_pin, verts=bm_pin.verts, cent=Vector((sx, -1.21, 0.36)), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"))
        finalize_bmesh_object(f"Carriage_SidePin_{'L' if sx < 0 else 'R'}", bm_pin, mats["brass"], parent=root, bevel_width=0.015, bevel_segments=1)

    return root


def clone_end_pedestal(src_root: bpy.types.Object, new_name: str) -> bpy.types.Object:
    """Create a symmetric pedestal instance sharing mesh datablocks & Cycles AO UVs with `src_root`."""
    dst_root = create_empty(new_name)
    src_prefix = src_root.name
    for child in list(bpy.context.scene.objects):
        if child.parent != src_root or child.type != "MESH":
            continue
        suffix = child.name[len(src_prefix):] if child.name.startswith(src_prefix) else f"_{child.name}"
        dup = bpy.data.objects.new(f"{new_name}{suffix}", child.data)
        dup.location = child.location.copy()
        dup.rotation_euler = child.rotation_euler.copy()
        dup.scale = child.scale.copy()
        bpy.context.scene.collection.objects.link(dup)
        dup.parent = dst_root
    return dst_root


def build_lens_mount_template(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Precision CNC anodized optical lens barrel with stepped retaining ring & spanner slots (optical center = 0,0,0)."""
    root = create_empty("Bench_LensMount_Template")

    # 360-degree stepped laboratory optical barrel cross-section (r, x) for lens radius 4.0 cm:
    # crisp satin chamfers + recessed front/rear retaining ring lip + fine outer grip groove.
    barrel_profile = [
        (3.97, -0.46),
        (4.10, -0.46),
        (4.16, -0.40),
        (4.26, -0.40),
        (4.32, -0.35),
        (4.45, -0.35),
        (4.50, -0.27),
        (4.50, -0.07),
        (4.44, -0.04),
        (4.44, 0.04),
        (4.50, 0.07),
        (4.50, 0.27),
        (4.45, 0.35),
        (4.32, 0.35),
        (4.26, 0.40),
        (4.16, 0.40),
        (4.10, 0.46),
        (3.97, 0.46),
        (3.97, 0.22),
        (3.97, -0.22),
    ]
    bm_barrel = make_lathe_bmesh(barrel_profile, segments=72, axis="X", close_loop=True)
    finalize_bmesh_object("LensMount_Barrel", bm_barrel, mats["bakelite"], parent=root, smooth=True, split_angle_deg=34.0, uv_mode="cyl_x")

    # Precision brass micro-accent retaining ring spanner-notch tabs (flush, non-protruding, authentic Thorlabs detail)
    for side_x in (-0.42, 0.42):
        for ang_deg in (90.0, 270.0):
            rad = math.radians(ang_deg)
            cy = 4.18 * math.cos(rad)
            cz = 4.18 * math.sin(rad)
            bm_tab = make_box_bmesh(0.06, 0.16, 0.12, center=(side_x, cy, cz))
            finalize_bmesh_object(
                f"LensMount_RetainerNotch_{'L' if side_x < 0 else 'R'}_{int(ang_deg)}",
                bm_tab,
                mats["brass"],
                parent=root,
                bevel_width=0.015,
                bevel_segments=1,
            )

    # Tapered CNC lower stem collar + anodized mounting boss joining barrel to vertical chrome rod
    stem_collar_profile = [
        (0.28, -5.02),
        (0.56, -5.02),
        (0.62, -4.94),
        (0.62, -4.46),
        (0.50, -4.34),
        (0.28, -4.34),
    ]
    bm_boss = make_lathe_bmesh(stem_collar_profile, segments=32, axis="Z", close_loop=True)
    finalize_bmesh_object("LensMount_StemBoss", bm_boss, mats["bakelite"], parent=root, smooth=True, split_angle_deg=36.0, uv_mode="cyl_z")

    # Thin brass lock-ring accent at the base of the lens stem boss
    bm_stem_ring = make_cylinder_bmesh(0.58, 0.58, 0.10, segments=28, center=(0.0, 0.0, -4.98))
    finalize_bmesh_object("LensMount_StemBrassRing", bm_stem_ring, mats["brass"], parent=root, bevel_width=0.015, bevel_segments=1, uv_mode="cyl_z")

    return root


def build_candle_templates(mats: dict[str, bpy.types.Material]) -> tuple[bpy.types.Object, bpy.types.Object]:
    """Turned brass drip saucer + sculpted paraffin wax melted top rim."""
    saucer_root = create_empty("Bench_CandleSaucer_Template")
    saucer_profile = [
        (0.01, -0.18),
        (0.95, -0.18),
        (1.22, -0.06),
        (1.56, 0.08),
        (1.62, 0.16),
        (1.54, 0.22),
        (1.42, 0.14),
        (1.12, 0.02),
        (0.66, 0.00),
        (0.01, 0.00),
    ]
    bm_saucer = make_lathe_bmesh(saucer_profile, segments=44, axis="Z", close_loop=True)
    finalize_bmesh_object("Candle_BrassSaucer", bm_saucer, mats["brass"], parent=saucer_root, smooth=True, split_angle_deg=42.0, uv_mode="cyl_z")

    # Sculpted wax top cap with concave melted pool & soft undulating rim (local Z=0 = wax top plane)
    wax_root = create_empty("Bench_CandleTopCap_Template")
    bm_cap = bmesh.new()
    segs = 36
    # Radial profile from wick crater -> raised rounded rim -> outer skirt overlapping cylinder
    rad_stations = [
        (0.06, -0.11),
        (0.24, -0.10),
        (0.46, -0.04),
        (0.60, 0.06),
        (0.67, 0.03),
        (0.68, -0.18),
        (0.66, -0.42),
    ]
    rings = []
    for r, z_base in rad_stations:
        ring = []
        for s in range(segs):
            ang = (s / segs) * 2.0 * math.pi
            # Organic asymmetrical melted-rim ripple & 3 subtle frozen wax drips
            rim_wave = 0.045 * math.sin(ang * 2.0 + 0.6) + 0.025 * math.cos(ang * 3.0 - 0.4)
            drip = 0.0
            if r > 0.64 and z_base < -0.1:
                drip_lobe = max(0.0, math.sin(ang * 3.0 + 0.3)) ** 4
                drip = -0.34 * drip_lobe
            z = z_base + (rim_wave if r > 0.35 else 0.0) + drip
            r_mod = r + (0.025 * max(0.0, math.sin(ang * 3.0 + 0.3)) ** 3 if r > 0.64 else 0.0)
            ring.append(bm_cap.verts.new(Vector((r_mod * math.cos(ang), r_mod * math.sin(ang), z))))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm_cap.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    finalize_bmesh_object("Candle_MeltedWaxCap", bm_cap, mats["wax"], parent=wax_root, smooth=True, split_angle_deg=55.0)
    return saucer_root, wax_root


def build_screen_clamp_template(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Chamfered aluminum optical-screen spring clamp with 16-flute knurled brass thumbscrew."""
    root = create_empty("Bench_ScreenClamp_Template")

    bm_jaw = make_box_bmesh(0.95, 1.85, 1.45, center=(0.0, 0.0, 0.0))
    finalize_bmesh_object("ScreenClamp_Body", bm_jaw, mats["steel"], parent=root, bevel_width=0.10, bevel_segments=2)

    bm_shaft = make_cylinder_bmesh(0.14, 0.14, 0.44, segments=16, center=(0.56, 0.0, -0.15), rot_y=math.pi * 0.5)
    finalize_bmesh_object("ScreenClamp_Shaft", bm_shaft, mats["brass"], parent=root, bevel_width=0.015, bevel_segments=1)

    bm_screw = create_knurled_handwheel_bmesh(
        radius=0.30, length=0.34, flutes=16, flute_depth=0.026, center_x=0.86, center_z=-0.15
    )
    finalize_bmesh_object("ScreenClamp_ThumbScrew", bm_screw, mats["brass"], parent=root, smooth=True, split_angle_deg=34.0)

    return root


def attach_ao_texture_to_material(
    mat: bpy.types.Material,
    ao_img: bpy.types.Image,
    uv_layer_name: str = "AO_UV",
) -> None:
    """Wire a Cycles-baked AO atlas into the official Blender glTF 2.0 `glTF Material Output` Occlusion slot on TEXCOORD_1."""
    if not mat.use_nodes or not mat.node_tree:
        return
    nt = mat.node_tree
    gltf_group = bpy.data.node_groups.get("glTF Material Output")
    if gltf_group is None:
        gltf_group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        gltf_group.interface.new_socket(
            name="Occlusion",
            in_out="INPUT",
            socket_type="NodeSocketFloat",
        )

    out_node = nt.nodes.new("ShaderNodeGroup")
    out_node.node_tree = gltf_group
    out_node.name = "glTF_Material_Output"
    out_node.location = (320, -220)

    uv_node = nt.nodes.new("ShaderNodeUVMap")
    uv_node.uv_map = uv_layer_name
    uv_node.location = (-420, -260)

    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.name = "Baked_AO_Tex"
    tex_node.image = ao_img
    tex_node.location = (-120, -260)

    nt.links.new(uv_node.outputs["UV"], tex_node.inputs["Vector"])
    nt.links.new(tex_node.outputs["Color"], out_node.inputs["Occlusion"])


def bake_bench_hardware_ao_atlas(
    assemblies: list[bpy.types.Object],
    materials_to_wire: list[bpy.types.Material],
    size: int = 1024,
    samples: int = 28,
) -> bpy.types.Image:
    """Bake real Cycles raytraced crevice & contact AO across separated bench hardware templates into a packed 1K atlas on AO_UV."""
    # Separate templates far apart so they only self-occlude their own crevices & joints
    saved_locs = {asm: asm.location.copy() for asm in assemblies}
    for idx, asm in enumerate(assemblies):
        asm.location = Vector((0.0, idx * 28.0, 0.0))

    mat_set = set(materials_to_wire)
    target_meshes: list[bpy.types.Object] = []
    for asm in assemblies:
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH" and obj.parent == asm and obj.data.materials and obj.data.materials[0] in mat_set:
                target_meshes.append(obj)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in target_meshes:
        if "AO_UV" not in obj.data.uv_layers:
            obj.data.uv_layers.new(name="AO_UV")
        obj.data.uv_layers.active = obj.data.uv_layers["AO_UV"]
        obj.select_set(True)

    bpy.context.view_layer.objects.active = target_meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.016)
    bpy.ops.uv.pack_islands(margin=0.012)
    bpy.ops.object.mode_set(mode="OBJECT")

    ao_img = bpy.data.images.new(name="OpticalBench_Baked_AO", width=size, height=size, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"
    ao_img.generated_color = (1.0, 1.0, 1.0, 1.0)

    for mat in materials_to_wire:
        attach_ao_texture_to_material(mat, ao_img, uv_layer_name="AO_UV")
        nt = mat.node_tree
        tex_node = nt.nodes.get("Baked_AO_Tex")
        if tex_node is not None:
            for n in nt.nodes:
                n.select = False
            tex_node.select = True
            nt.nodes.active = tex_node

    scene = bpy.context.scene
    prev_engine = scene.render.engine
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    world = bpy.data.worlds.new("Bench_AO_Bake_World")
    scene.world = world
    if hasattr(world, "light_settings"):
        world.light_settings.distance = 2.4
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = True

    bpy.ops.object.select_all(action="DESELECT")
    for obj in target_meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = target_meshes[0]
    bpy.ops.object.bake(type="AO")
    ao_img.pack()

    # Restore active UVMap as TEXCOORD_0 and reset template positions
    for obj in target_meshes:
        if "UVMap" in obj.data.uv_layers:
            obj.data.uv_layers.active = obj.data.uv_layers["UVMap"]
    for asm, loc in saved_locs.items():
        asm.location = loc
    scene.render.engine = prev_engine
    print(f"[build_convex_lens_bench] Baked Cycles AO atlas ({size}x{size}, {samples} spp) across {len(target_meshes)} hardware meshes")
    return ao_img


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    reset_scene()
    mats = make_custom_materials()

    ped_l = build_end_pedestal("Bench_EndPedestal_L", mats)
    carriage = build_carriage_template(mats)
    lens_mount = build_lens_mount_template(mats)
    saucer, wax_cap = build_candle_templates(mats)
    screen_clamp = build_screen_clamp_template(mats)

    # Bake Cycles AO once across unique templates (including sculpted wax_cap; ped_r shares ped_l meshes + AO UVs)
    bake_bench_hardware_ao_atlas(
        assemblies=[ped_l, carriage, lens_mount, saucer, wax_cap, screen_clamp],
        materials_to_wire=[mats["cast_iron"], mats["steel"], mats["brass"], mats["bakelite"], mats["rubber"], mats["wax"]],
        size=768,
        samples=32,
    )

    # Instantiate symmetric right pedestal sharing baked mesh datablocks & AO UVs
    clone_end_pedestal(ped_l, "Bench_EndPedestal_R")

    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))

    copyright_str = load_copyright_string()
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_copyright=copyright_str,
    )

    source_meta = {
        "schemaVersion": "1.2",
        "generator": "tools/blender/build_convex_lens_bench.py",
        "blenderVersion": bpy.app.version_string,
        "unitScale": "1 unit = 1 cm (matches src/render/optics/opticalBenchBuilder.ts)",
        "copyright": copyright_str,
        "license": "CC BY-NC-SA 4.0",
        "attributionMaterials": ["Bench_AttributionPlaque_Mat"],
        "nameplateSources": ["assets/nameplates/convex-lens-bench-plaque.png"],
        "stableNodeNames": {
            "pedestals": ["Bench_EndPedestal_L", "Bench_EndPedestal_R"],
            "carriage": "Bench_Carriage_Template",
            "lensMount": "Bench_LensMount_Template",
            "candleSaucer": "Bench_CandleSaucer_Template",
            "candleTopCap": "Bench_CandleTopCap_Template",
            "screenClamp": "Bench_ScreenClamp_Template",
        },
        "thirdPartyAssets": [],
    }
    OUT_SOURCE.write_text(json.dumps(source_meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[build_convex_lens_bench] Exported {OUT_GLB} ({OUT_GLB.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
