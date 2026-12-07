"""Build PhysicsVizLab's reusable Blender 4.5 LTS Laboratory Asset Library.

Follows Blender Studio's Asset/Shot separation and Khronos glTF 2.0 metric
scale (1 Blender unit = 1 meter):
  - All 13 PBR materials are sourced strictly from `src/design/physicalMaterials.json`
    via `tools/blender/pbr_materials.py` (single source of truth with Three.js),
    with single-sided backface culling on opaque solids and `KHR_materials_volume`
    thickness wiring on transmissive optical materials.
  - Every mesh asset has bevelled edges, 100% UV coverage (`UVMap`), and flat
    end-cap shading on n-gon cylinder caps (zero smooth-ngon pillowing).
  - Materials, studio softbox rig, and 7 reusable metric lab apparatus collections
    are marked as native Blender Assets (`asset_mark()`) under deterministic
    catalog UUIDs matching `assets/library/blender_assets.cats.txt`.
  - Emits `assets/library/lab_kit.source.json` with SHA-256 digest, complete PBR
    fields, and metric bounding boxes for automated validation
    (`corepack pnpm validate:lab-library`).
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import (  # noqa: E402
    create_principled_material,
    load_physical_materials_registry,
)

ROOT = SCRIPT_DIR.parents[1]
LIB_DIR = ROOT / "assets" / "library"
BLEND_PATH = LIB_DIR / "lab_kit.blend"
CATS_PATH = LIB_DIR / "blender_assets.cats.txt"
SOURCE_PATH = LIB_DIR / "lab_kit.source.json"
ATTRIBUTION_PATH = ROOT / "src" / "design" / "attribution.json"
ATTRIBUTION = json.loads(ATTRIBUTION_PATH.read_text(encoding="utf-8"))

# Deterministic Blender Asset Catalog UUIDs (RFC 4122 v4-formatted stable IDs)
CATALOGS = {
    "Materials": ("a4c01b10-6e3f-4c92-9f01-100000000001", "PhysicsVizLab/Materials"),
    "Studio": ("a4c01b10-6e3f-4c92-9f01-100000000002", "PhysicsVizLab/Studio"),
    "Apparatus": ("a4c01b10-6e3f-4c92-9f01-100000000003", "PhysicsVizLab/Apparatus"),
    "Rigs": ("a4c01b10-6e3f-4c92-9f01-100000000004", "PhysicsVizLab/Rigs"),
}


def write_catalog_file() -> None:
    LIB_DIR.mkdir(parents=True, exist_ok=True)
    lines = [
        "# This is an Asset Catalog Definition file for Blender.",
        "#",
        "# Generated deterministically by tools/blender/build_lab_asset_library.py",
        "",
        "VERSION 1",
        "",
    ]
    for simple_name, (uuid_str, path_str) in CATALOGS.items():
        lines.append(f"{uuid_str}:{path_str}:{simple_name}")
    CATS_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def apply_box_uv(bm: bmesh.types.BMesh, scale: float = 10.0) -> None:
    """Assign deterministic triplanar box UVs so 100% of mesh primitives carry TEXCOORD_0."""
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)


def build_mesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    material,
    collection,
    *,
    bevel_width: float = 0.0,
    bevel_segments: int = 2,
    smooth: bool = True,
):
    if bevel_width > 0.0 and len(bm.edges) > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel_width,
            offset_type="OFFSET",
            segments=bevel_segments,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    apply_box_uv(bm)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if len(mesh.polygons) > 0:
        # Keep flat n-gon cylinder end-caps flat-shaded to prevent metallic pillowing artifacts;
        # curved side quads & bevels get smooth shading when requested.
        flags = [bool(smooth and len(p.vertices) <= 4) for p in mesh.polygons]
        mesh.polygons.foreach_set("use_smooth", flags)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(material)
    collection.objects.link(obj)
    return obj


def add_box(
    name: str,
    size: tuple[float, float, float],
    center: tuple[float, float, float],
    material,
    collection,
    *,
    bevel_width: float = 0.0012,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)))
    if any(abs(a) > 1e-6 for a in rot_euler):
        rot_m = Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[0], 4, "X")
        bmesh.ops.transform(bm, matrix=rot_m, verts=bm.verts)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(center))
    return build_mesh_object(name, bm, material, collection, bevel_width=bevel_width, smooth=False)


def add_cylinder(
    name: str,
    radius: float,
    depth: float,
    center: tuple[float, float, float],
    material,
    collection,
    *,
    radius2: float | None = None,
    segments: int = 24,
    bevel_width: float = 0.0005,
    rot_euler: tuple[float, float, float] = (0.0, 0.0, 0.0),
):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius if radius2 is None else radius2,
        depth=depth,
    )
    if any(abs(a) > 1e-6 for a in rot_euler):
        rot_m = Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[0], 4, "X")
        bmesh.ops.transform(bm, matrix=rot_m, verts=bm.verts)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(center))
    return build_mesh_object(name, bm, material, collection, bevel_width=bevel_width, smooth=True)


def add_mini_binding_post(
    prefix: str,
    x: float,
    y: float,
    base_z: float,
    materials: dict,
    collection,
    *,
    scale: float = 1.0,
) -> None:
    """Place a grounded brass + bakelite binding post sub-assembly at (x, y, base_z)."""
    add_cylinder(
        f"{prefix}_Collar",
        0.0065 * scale,
        0.004 * scale,
        (x, y, base_z + 0.002 * scale),
        materials["bakelite"],
        collection,
        radius2=0.006 * scale,
        segments=20,
        bevel_width=0.0004 * scale,
    )
    add_cylinder(
        f"{prefix}_Stud",
        0.0028 * scale,
        0.012 * scale,
        (x, y, base_z + 0.010 * scale),
        materials["brass"],
        collection,
        segments=16,
        bevel_width=0.0002 * scale,
    )
    add_cylinder(
        f"{prefix}_Nut",
        0.0062 * scale,
        0.011 * scale,
        (x, y, base_z + 0.0165 * scale),
        materials["brass"],
        collection,
        radius2=0.0058 * scale,
        segments=20,
        bevel_width=0.0006 * scale,
    )


def mark_asset(id_block, catalog_key: str, description: str, tags: list[str]) -> None:
    id_block.asset_mark()
    asset_data = id_block.asset_data
    asset_data.catalog_id = CATALOGS[catalog_key][0]
    asset_data.description = description
    asset_data.author = ATTRIBUTION["author"]["metaAuthor"]
    asset_data.copyright = ATTRIBUTION["licenses"]["assetCopyright"]
    asset_data.license = ATTRIBUTION["licenses"]["content"]["name"]
    for tag in tags:
        asset_data.tags.new(tag, skip_if_exists=True)


def create_studio_rig_collection(materials: dict):
    col = bpy.data.collections.new("PVL_Studio_SoftboxRig")
    bpy.context.scene.collection.children.link(col)

    add_box("Studio_LabBench", (1.6, 1.0, 0.02), (0.0, 0.0, -0.01), materials["lab-bench"], col, bevel_width=0.002)

    def add_area_light(
        name: str,
        loc: tuple[float, float, float],
        target: tuple[float, float, float],
        energy: float,
        size_x: float,
        size_y: float,
        color: tuple[float, float, float],
    ):
        light_data = bpy.data.lights.new(name=name, type="AREA")
        light_data.shape = "RECTANGLE"
        light_data.energy = energy
        light_data.size = size_x
        light_data.size_y = size_y
        light_data.color = color
        light_obj = bpy.data.objects.new(name=name, object_data=light_data)
        light_obj.location = loc
        direction = Vector(target) - Vector(loc)
        light_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        col.objects.link(light_obj)

    add_area_light("Studio_Key_Overhead", (0.08, -0.45, 0.85), (0.0, 0.0, 0.04), 48.0, 0.95, 0.36, (1.0, 0.97, 0.92))
    add_area_light("Studio_Rim_CoolLeft", (-0.85, 0.40, 0.42), (0.0, 0.0, 0.04), 26.0, 0.45, 0.55, (0.72, 0.89, 1.0))
    add_area_light("Studio_Fill_WarmRight", (0.78, -0.35, 0.36), (0.0, 0.0, 0.04), 18.0, 0.50, 0.40, (1.0, 0.94, 0.84))

    mark_asset(
        col,
        "Studio",
        "Standard metric (1 unit = 1 m) three-point softbox lighting rig and satin lab bench for junior-high physics apparatus.",
        ["studio", "lighting", "softbox", "metric"],
    )
    return col


def create_binding_post_collection(materials: dict):
    """Metric laboratory brass binding post (diameter 18 mm, total height 32 mm, base at z = 0)."""
    col = bpy.data.collections.new("PVL_Apparatus_BindingPost")
    bpy.context.scene.collection.children.link(col)

    add_cylinder("BindingPost_InsulatorCollar", 0.009, 0.006, (0.0, 0.0, 0.003), materials["bakelite"], col, radius2=0.0085, bevel_width=0.0006)
    add_cylinder("BindingPost_BrassStud", 0.0035, 0.018, (0.0, 0.0, 0.015), materials["brass"], col, segments=20, bevel_width=0.0003)
    add_cylinder("BindingPost_BrassNut", 0.008, 0.016, (0.0, 0.0, 0.024), materials["brass"], col, radius2=0.0076, bevel_width=0.0009)

    mark_asset(
        col,
        "Apparatus",
        "Reusable 1:1 metric brass binding post (18 mm x 32 mm) with bakelite insulating collar.",
        ["electricity", "terminal", "brass", "metric"],
    )
    return col


def create_convex_lens_collection(materials: dict):
    """Metric biconvex optical crown-glass lens (Ø 60 mm, R = 120 mm, IOR = 1.517) in cast-iron mount."""
    col = bpy.data.collections.new("PVL_Apparatus_ConvexLens")
    bpy.context.scene.collection.children.link(col)

    lens_radius = 0.030
    curve_radius = 0.120
    center_z = 0.068
    edge_half_t = 0.0022
    sagitta = curve_radius - math.sqrt(curve_radius**2 - lens_radius**2)

    bm = bmesh.new()
    radial_steps = 10
    ring_segs = 32

    def build_cap(sign: float):
        rings = []
        for ir in range(1, radial_steps + 1):
            r = lens_radius * (ir / radial_steps)
            local_sag = curve_radius - math.sqrt(curve_radius**2 - r**2)
            y_val = sign * (edge_half_t + sagitta - local_sag)
            ring = []
            for ia in range(ring_segs):
                ang = (2.0 * math.pi * ia) / ring_segs
                ring.append(bm.verts.new((r * math.cos(ang), y_val, center_z + r * math.sin(ang))))
            rings.append(ring)
        apex = bm.verts.new((0.0, sign * (edge_half_t + sagitta), center_z))
        first_ring = rings[0]
        for ia in range(ring_segs):
            v1 = first_ring[ia]
            v2 = first_ring[(ia + 1) % ring_segs]
            bm.faces.new((apex, v1, v2) if sign > 0 else (apex, v2, v1))
        for ir in range(len(rings) - 1):
            r_a, r_b = rings[ir], rings[ir + 1]
            for ia in range(ring_segs):
                ib = (ia + 1) % ring_segs
                verts = (r_a[ia], r_b[ia], r_b[ib], r_a[ib])
                bm.faces.new(verts if sign > 0 else tuple(reversed(verts)))
        return rings[-1]

    front_rim = build_cap(1.0)
    back_rim = build_cap(-1.0)
    for ia in range(ring_segs):
        ib = (ia + 1) % ring_segs
        bm.faces.new((front_rim[ia], back_rim[ia], back_rim[ib], front_rim[ib]))

    build_mesh_object("ConvexLens_GlassElement", bm, materials["optical-glass"], col, smooth=True)

    # Cast-iron lens frame ring + stem + foot
    bm_ring = bmesh.new()
    outer_r = lens_radius + 0.0045
    inner_r = lens_radius - 0.0005
    ring_half_y = 0.0055
    for ia in range(ring_segs):
        ib = (ia + 1) % ring_segs
        a0, a1 = (2.0 * math.pi * ia) / ring_segs, (2.0 * math.pi * ib) / ring_segs
        pts = [
            (inner_r * math.cos(a0), -ring_half_y, center_z + inner_r * math.sin(a0)),
            (outer_r * math.cos(a0), -ring_half_y, center_z + outer_r * math.sin(a0)),
            (outer_r * math.cos(a0), ring_half_y, center_z + outer_r * math.sin(a0)),
            (inner_r * math.cos(a0), ring_half_y, center_z + inner_r * math.sin(a0)),
            (inner_r * math.cos(a1), -ring_half_y, center_z + inner_r * math.sin(a1)),
            (outer_r * math.cos(a1), -ring_half_y, center_z + outer_r * math.sin(a1)),
            (outer_r * math.cos(a1), ring_half_y, center_z + outer_r * math.sin(a1)),
            (inner_r * math.cos(a1), ring_half_y, center_z + inner_r * math.sin(a1)),
        ]
        vs = [bm_ring.verts.new(p) for p in pts]
        bm_ring.faces.new((vs[0], vs[1], vs[5], vs[4]))
        bm_ring.faces.new((vs[1], vs[2], vs[6], vs[5]))
        bm_ring.faces.new((vs[2], vs[3], vs[7], vs[6]))
        bm_ring.faces.new((vs[3], vs[0], vs[4], vs[7]))
    bmesh.ops.remove_doubles(bm_ring, verts=bm_ring.verts, dist=1e-6)
    build_mesh_object("ConvexLens_RimFrame", bm_ring, materials["cast-iron"], col, bevel_width=0.0006)

    add_cylinder("ConvexLens_Stem", 0.0045, 0.024, (0.0, 0.0, 0.024), materials["steel-rod"], col, segments=20, bevel_width=0.0004)
    add_box("ConvexLens_FootBase", (0.056, 0.034, 0.012), (0.0, 0.0, 0.006), materials["cast-iron"], col, bevel_width=0.0014)

    mark_asset(
        col,
        "Apparatus",
        "Reusable 1:1 metric optical biconvex BK7 crown-glass lens (Ø 60 mm, IOR = 1.517) in cast-iron mount.",
        ["optics", "lens", "glass", "metric"],
    )
    return col


def create_universal_base_collection(materials: dict):
    """Metric laboratory apparatus mounting plinth (160 mm x 90 mm x 18 mm, base at z = 0)."""
    col = bpy.data.collections.new("PVL_Apparatus_UniversalBase")
    bpy.context.scene.collection.children.link(col)

    add_box("UniversalBase_Deck", (0.160, 0.090, 0.014), (0.0, 0.0, 0.011), materials["bakelite"], col, bevel_width=0.0022)

    for idx, (sx, sy) in enumerate(((-0.068, -0.034), (0.068, -0.034), (-0.068, 0.034), (0.068, 0.034))):
        add_cylinder(
            f"UniversalBase_Pad_{idx + 1}",
            0.007,
            0.004,
            (sx, sy, 0.002),
            materials["cast-iron"],
            col,
            radius2=0.0075,
            segments=16,
            bevel_width=0.0005,
        )

    mark_asset(
        col,
        "Apparatus",
        "Reusable 1:1 metric bakelite and cast-iron laboratory plinth (160 mm x 90 mm x 18 mm).",
        ["apparatus", "base", "plinth", "metric"],
    )
    return col


def create_meter_body_collection(materials: dict):
    """Metric inclined-face analog ammeter/voltmeter housing (100 mm x 92 mm x 90 mm, z = 0)."""
    col = bpy.data.collections.new("PVL_Apparatus_MeterBody")
    bpy.context.scene.collection.children.link(col)

    # Lower terminal plinth (z = 0..22 mm)
    add_box("MeterBody_BasePlinth", (0.100, 0.092, 0.022), (0.0, 0.0, 0.011), materials["bakelite"], col, bevel_width=0.002)
    # Upper meter console tilted backward (-22 deg around +X) so the front (-Y) dial tilts UP toward viewer
    tilt = math.radians(-22.0)
    shell_center = Vector((0.0, 0.014, 0.052))
    rot_x = Matrix.Rotation(tilt, 4, "X")
    # Local front face normal points along -Y; transform offsets along local axes for flush assembly
    local_to_world = lambda lx, ly, lz: tuple(shell_center + (rot_x @ Vector((lx, ly, lz))))

    add_box("MeterBody_UpperShell", (0.096, 0.052, 0.064), tuple(shell_center), materials["bakelite"], col, bevel_width=0.0025, rot_euler=(tilt, 0.0, 0.0))
    # Porcelain dial backing flush on front face (local y = -0.0255)
    add_box("MeterBody_DialPlate", (0.076, 0.003, 0.044), local_to_world(0.0, -0.0255, 0.004), materials["porcelain"], col, bevel_width=0.0004, rot_euler=(tilt, 0.0, 0.0))
    # Optical glass protective window seated 2 mm in front of dial
    add_box("MeterBody_GlassWindow", (0.080, 0.0025, 0.048), local_to_world(0.0, -0.0282, 0.004), materials["optical-glass"], col, bevel_width=0.0003, rot_euler=(tilt, 0.0, 0.0))
    # Zero-adjust brass screw centered cleanly below the dial on the inclined front bezel
    add_cylinder("MeterBody_ZeroAdjust", 0.004, 0.004, local_to_world(0.0, -0.0275, -0.023), materials["brass"], col, segments=16, bevel_width=0.0004, rot_euler=(math.pi * 0.5 + tilt, 0.0, 0.0))
    # 3 front binding posts (-, range1, range2) cleanly clear of the angled console
    for idx, px in enumerate((-0.032, 0.0, 0.032)):
        add_mini_binding_post(f"MeterBody_Post_{idx + 1}", px, -0.033, 0.022, materials, col, scale=0.82)

    mark_asset(
        col,
        "Apparatus",
        "Reusable 1:1 metric inclined analog ammeter/voltmeter body with BK7 optical-glass window and 3 brass binding posts.",
        ["electricity", "meter", "ammeter", "voltmeter", "metric"],
    )
    return col


def create_knife_switch_collection(materials: dict):
    """Metric SPST laboratory knife switch (96 mm x 52 mm x 42 mm, z = 0)."""
    col = bpy.data.collections.new("PVL_Apparatus_KnifeSwitch")
    bpy.context.scene.collection.children.link(col)

    # Bakelite base (z = 0..12 mm)
    add_box("KnifeSwitch_Base", (0.096, 0.052, 0.012), (0.0, 0.0, 0.006), materials["bakelite"], col, bevel_width=0.0018)
    # Left & right binding posts
    add_mini_binding_post("KnifeSwitch_PostL", -0.036, 0.0, 0.012, materials, col, scale=0.85)
    add_mini_binding_post("KnifeSwitch_PostR", 0.036, 0.0, 0.012, materials, col, scale=0.85)
    # Copper contact strips connecting posts to hinge/jaw
    add_box("KnifeSwitch_StripL", (0.024, 0.010, 0.0025), (-0.026, 0.0, 0.0132), materials["copper"], col, bevel_width=0.0003)
    add_box("KnifeSwitch_StripR", (0.024, 0.010, 0.0025), (0.026, 0.0, 0.0132), materials["copper"], col, bevel_width=0.0003)
    # Left brass hinge bracket & right U-clip jaw
    add_box("KnifeSwitch_HingeJawL", (0.008, 0.010, 0.014), (-0.016, 0.0, 0.019), materials["brass"], col, bevel_width=0.0006)
    add_box("KnifeSwitch_ClipJawFront", (0.008, 0.0025, 0.015), (0.018, -0.004, 0.0195), materials["brass"], col, bevel_width=0.0004)
    add_box("KnifeSwitch_ClipJawBack", (0.008, 0.0025, 0.015), (0.018, 0.004, 0.0195), materials["brass"], col, bevel_width=0.0004)
    # Pivoting copper blade (open at 24 deg for clear teaching silhouette)
    open_ang = math.radians(-24.0)
    blade_len = 0.044
    pivot_x, pivot_z = -0.016, 0.021
    bx = pivot_x + 0.5 * blade_len * math.cos(-open_ang)
    bz = pivot_z + 0.5 * blade_len * math.sin(-open_ang)
    add_box("KnifeSwitch_CopperBlade", (blade_len, 0.0032, 0.007), (bx, 0.0, bz), materials["copper"], col, bevel_width=0.0004, rot_euler=(0.0, open_ang, 0.0))
    # Insulated bakelite handle at blade tip
    hx = pivot_x + (blade_len + 0.008) * math.cos(-open_ang)
    hz = pivot_z + (blade_len + 0.008) * math.sin(-open_ang)
    add_cylinder("KnifeSwitch_Handle", 0.0055, 0.020, (hx, 0.0, hz), materials["bakelite"], col, segments=20, bevel_width=0.0008, rot_euler=(0.0, math.pi * 0.5 + open_ang, 0.0))

    mark_asset(
        col,
        "Apparatus",
        "Reusable 1:1 metric single-pole single-throw (SPST) lab knife switch with copper blade and brass binding posts.",
        ["electricity", "switch", "copper", "metric"],
    )
    return col


def create_battery_holder_collection(materials: dict):
    """Metric dual-cell laboratory battery holder (84 mm x 50 mm x 26 mm, z = 0)."""
    col = bpy.data.collections.new("PVL_Apparatus_BatteryHolder")
    bpy.context.scene.collection.children.link(col)

    # Tray floor & walls (z = 0..22 mm)
    add_box("BatteryHolder_Floor", (0.084, 0.050, 0.005), (0.0, 0.0, 0.0025), materials["bakelite"], col, bevel_width=0.0008)
    add_box("BatteryHolder_WallFront", (0.084, 0.004, 0.020), (0.0, -0.023, 0.012), materials["bakelite"], col, bevel_width=0.0008)
    add_box("BatteryHolder_WallBack", (0.084, 0.004, 0.020), (0.0, 0.023, 0.012), materials["bakelite"], col, bevel_width=0.0008)
    add_box("BatteryHolder_EndLeft", (0.004, 0.044, 0.020), (-0.040, 0.0, 0.012), materials["bakelite"], col, bevel_width=0.0008)
    add_box("BatteryHolder_EndRight", (0.004, 0.044, 0.020), (0.040, 0.0, 0.012), materials["bakelite"], col, bevel_width=0.0008)
    add_box("BatteryHolder_CenterDivider", (0.076, 0.003, 0.016), (0.0, 0.0, 0.010), materials["bakelite"], col, bevel_width=0.0005)

    # Metallic battery contacts (steel spring plates on left, brass positive tabs on right)
    for idx, cy in enumerate((-0.011, 0.011)):
        add_box(f"BatteryHolder_SpringPlate_{idx + 1}", (0.0025, 0.014, 0.014), (-0.0365, cy, 0.012), materials["steel-rod"], col, bevel_width=0.0003)
        add_box(f"BatteryHolder_PosContact_{idx + 1}", (0.0025, 0.012, 0.014), (0.0365, cy, 0.012), materials["brass"], col, bevel_width=0.0003)

    # External side brass terminals
    add_mini_binding_post("BatteryHolder_TermNeg", -0.032, -0.023, 0.022, materials, col, scale=0.72)
    add_mini_binding_post("BatteryHolder_TermPos", 0.032, -0.023, 0.022, materials, col, scale=0.72)

    mark_asset(
        col,
        "Apparatus",
        "Reusable 1:1 metric dual-cell laboratory battery holder with steel spring contacts and brass terminals.",
        ["electricity", "power", "battery", "metric"],
    )
    return col


def create_optical_rail_collection(materials: dict):
    """Metric 0.60 m optical bench rail with dual steel guide rods & sliding rider carriage (z = 0)."""
    col = bpy.data.collections.new("PVL_Apparatus_OpticalRail")
    bpy.context.scene.collection.children.link(col)

    rail_len = 0.600
    rod_z = 0.026
    rod_y = 0.013

    # Twin precision steel guide rails along X
    add_cylinder("OpticalRail_RodFront", 0.0045, rail_len, (0.0, -rod_y, rod_z), materials["steel-rod"], col, segments=20, bevel_width=0.0004, rot_euler=(0.0, math.pi * 0.5, 0.0))
    add_cylinder("OpticalRail_RodBack", 0.0045, rail_len, (0.0, rod_y, rod_z), materials["steel-rod"], col, segments=20, bevel_width=0.0004, rot_euler=(0.0, math.pi * 0.5, 0.0))
    # Graduated scale bar seated between rods
    add_box("OpticalRail_ScaleBar", (rail_len - 0.030, 0.014, 0.006), (0.0, 0.0, 0.016), materials["porcelain"], col, bevel_width=0.0006)

    # Left & right cast-iron leveling end-stands (grounded at z = 0)
    for tag, sx in (("Left", -0.286), ("Right", 0.286)):
        add_box(f"OpticalRail_EndFoot_{tag}", (0.028, 0.058, 0.010), (sx, 0.0, 0.005), materials["cast-iron"], col, bevel_width=0.0014)
        add_box(f"OpticalRail_EndBlock_{tag}", (0.020, 0.042, 0.028), (sx, 0.0, 0.022), materials["cast-iron"], col, bevel_width=0.0014)

    # Sliding optical rider carriage with brass locking thumb-screw
    add_box("OpticalRail_RiderCarriage", (0.048, 0.046, 0.022), (0.0, 0.0, 0.027), materials["cast-iron"], col, bevel_width=0.0016)
    add_cylinder("OpticalRail_RiderLockScrew", 0.005, 0.014, (0.0, -0.029, 0.027), materials["brass"], col, segments=18, bevel_width=0.0006, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    mark_asset(
        col,
        "Apparatus",
        "Reusable 1:1 metric 600 mm optical bench rail with dual steel guide rods, scale bar, and sliding rider.",
        ["optics", "rail", "bench", "metric"],
    )
    return col


def _create_gn_host_object(name: str, collection, material):
    mesh = bpy.data.meshes.new(name)
    mesh.uv_layers.new(name="UVMap")
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def _triangulate_ngons(nt, mesh_socket):
    """Triangulate only n-gon faces (vertex_count > 4) so curved quads stay clean and smooth_ngons == 0."""
    face_nbr = nt.nodes.new("GeometryNodeInputMeshFaceNeighbors")
    cmp = nt.nodes.new("FunctionNodeCompare")
    cmp.data_type = "INT"
    cmp.operation = "GREATER_THAN"
    cmp.inputs["B"].default_value = 4
    nt.links.new(face_nbr.outputs["Vertex Count"], cmp.inputs["A"])

    tri = nt.nodes.new("GeometryNodeTriangulate")
    nt.links.new(mesh_socket, tri.inputs["Mesh"])
    nt.links.new(cmp.outputs["Result"], tri.inputs["Selection"])
    return tri.outputs["Mesh"]


def _add_gn_uv_and_material(nt, geom_socket, mat_socket):
    """Store planar/triplanar UVMap on face corners and bind material inside Geometry Nodes."""
    pos = nt.nodes.new("GeometryNodeInputPosition")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    scale_x = nt.nodes.new("ShaderNodeMath")
    scale_x.operation = "MULTIPLY"
    scale_x.inputs[1].default_value = 10.0
    scale_y = nt.nodes.new("ShaderNodeMath")
    scale_y.operation = "MULTIPLY"
    scale_y.inputs[1].default_value = 10.0
    nt.links.new(pos.outputs["Position"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["X"], scale_x.inputs[0])
    nt.links.new(sep.outputs["Z"], scale_y.inputs[0])
    nt.links.new(scale_x.outputs["Value"], comb.inputs["X"])
    nt.links.new(scale_y.outputs["Value"], comb.inputs["Y"])

    store_uv = nt.nodes.new("GeometryNodeStoreNamedAttribute")
    store_uv.data_type = "FLOAT2"
    store_uv.domain = "CORNER"
    store_uv.inputs["Name"].default_value = "UVMap"
    nt.links.new(geom_socket, store_uv.inputs["Geometry"])
    nt.links.new(comb.outputs["Vector"], store_uv.inputs["Value"])

    set_mat = nt.nodes.new("GeometryNodeSetMaterial")
    nt.links.new(store_uv.outputs["Geometry"], set_mat.inputs["Geometry"])
    nt.links.new(mat_socket, set_mat.inputs["Material"])
    return set_mat.outputs["Geometry"]


def create_vector_arrow_rig_collection(materials: dict):
    """Parametric Geometry Nodes 3D physics vector arrow (length changes without arrowhead distortion)."""
    col = bpy.data.collections.new("PVL_Rig_VectorArrow")
    bpy.context.scene.collection.children.link(col)

    obj = _create_gn_host_object("Rig_VectorArrow", col, materials["magnet-north"])
    ng = bpy.data.node_groups.new("PVL_GN_VectorArrow", "GeometryNodeTree")
    ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    s_len = ng.interface.new_socket(name="Length", in_out="INPUT", socket_type="NodeSocketFloat")
    s_len.default_value = 0.14
    s_len.min_value = 0.04
    s_sr = ng.interface.new_socket(name="ShaftRadius", in_out="INPUT", socket_type="NodeSocketFloat")
    s_sr.default_value = 0.0052
    s_sr.min_value = 0.001
    s_hl = ng.interface.new_socket(name="HeadLength", in_out="INPUT", socket_type="NodeSocketFloat")
    s_hl.default_value = 0.036
    s_hl.min_value = 0.008
    s_hr = ng.interface.new_socket(name="HeadRadius", in_out="INPUT", socket_type="NodeSocketFloat")
    s_hr.default_value = 0.0135
    s_hr.min_value = 0.003
    s_mat = ng.interface.new_socket(name="Material", in_out="INPUT", socket_type="NodeSocketMaterial")
    s_mat.default_value = materials["magnet-north"]

    n_in = ng.nodes.new("NodeGroupInput")
    n_out = ng.nodes.new("NodeGroupOutput")

    # shaft_len = max(0.01, Length - HeadLength)
    sub = ng.nodes.new("ShaderNodeMath")
    sub.operation = "SUBTRACT"
    ng.links.new(n_in.outputs["Length"], sub.inputs[0])
    ng.links.new(n_in.outputs["HeadLength"], sub.inputs[1])

    shaft_len = ng.nodes.new("ShaderNodeMath")
    shaft_len.operation = "MAXIMUM"
    shaft_len.inputs[1].default_value = 0.01
    ng.links.new(sub.outputs["Value"], shaft_len.inputs[0])

    # Shaft cylinder (centered at Z=0 => translate by +shaft_len/2 so base sits at z=0)
    cyl = ng.nodes.new("GeometryNodeMeshCylinder")
    cyl.fill_type = "TRIANGLE_FAN"
    cyl.inputs["Vertices"].default_value = 28
    ng.links.new(n_in.outputs["ShaftRadius"], cyl.inputs["Radius"])
    ng.links.new(shaft_len.outputs["Value"], cyl.inputs["Depth"])

    smooth_cyl = ng.nodes.new("GeometryNodeSetShadeSmooth")
    smooth_cyl.inputs["Shade Smooth"].default_value = True
    ng.links.new(cyl.outputs["Mesh"], smooth_cyl.inputs["Geometry"])
    ng.links.new(cyl.outputs["Side"], smooth_cyl.inputs["Selection"])

    shaft_z = ng.nodes.new("ShaderNodeMath")
    shaft_z.operation = "MULTIPLY"
    shaft_z.inputs[1].default_value = 0.5
    ng.links.new(shaft_len.outputs["Value"], shaft_z.inputs[0])

    shaft_vec = ng.nodes.new("ShaderNodeCombineXYZ")
    ng.links.new(shaft_z.outputs["Value"], shaft_vec.inputs["Z"])

    xform_shaft = ng.nodes.new("GeometryNodeTransform")
    ng.links.new(smooth_cyl.outputs["Geometry"], xform_shaft.inputs["Geometry"])
    ng.links.new(shaft_vec.outputs["Vector"], xform_shaft.inputs["Translation"])

    # Arrowhead cone (base sits at Z=0, apex at Z=Depth => translate directly by shaft_len)
    cone = ng.nodes.new("GeometryNodeMeshCone")
    cone.fill_type = "TRIANGLE_FAN"
    cone.inputs["Vertices"].default_value = 28
    cone.inputs["Radius Top"].default_value = 0.0
    ng.links.new(n_in.outputs["HeadRadius"], cone.inputs["Radius Bottom"])
    ng.links.new(n_in.outputs["HeadLength"], cone.inputs["Depth"])

    smooth_cone = ng.nodes.new("GeometryNodeSetShadeSmooth")
    smooth_cone.inputs["Shade Smooth"].default_value = True
    ng.links.new(cone.outputs["Mesh"], smooth_cone.inputs["Geometry"])
    ng.links.new(cone.outputs["Side"], smooth_cone.inputs["Selection"])

    head_vec = ng.nodes.new("ShaderNodeCombineXYZ")
    ng.links.new(shaft_len.outputs["Value"], head_vec.inputs["Z"])

    xform_head = ng.nodes.new("GeometryNodeTransform")
    ng.links.new(smooth_cone.outputs["Geometry"], xform_head.inputs["Geometry"])
    ng.links.new(head_vec.outputs["Vector"], xform_head.inputs["Translation"])

    join = ng.nodes.new("GeometryNodeJoinGeometry")
    ng.links.new(xform_shaft.outputs["Geometry"], join.inputs["Geometry"])
    ng.links.new(xform_head.outputs["Geometry"], join.inputs["Geometry"])

    final_geom = _add_gn_uv_and_material(ng, join.outputs["Geometry"], n_in.outputs["Material"])
    ng.links.new(final_geom, n_out.inputs["Geometry"])

    mod = obj.modifiers.new(name="PVL_VectorArrow_GN", type="NODES")
    mod.node_group = ng

    mark_asset(
        col,
        "Rigs",
        "Parametric Geometry Nodes 3D physics vector arrow (scales shaft length without distorting arrowhead, z >= 0).",
        ["rig", "geometry-nodes", "vector", "arrow", "metric"],
    )
    return col


def create_helical_spring_rig_collection(materials: dict):
    """Parametric Geometry Nodes Hooke's Law helical spring (preserves wire gauge while stretching)."""
    col = bpy.data.collections.new("PVL_Rig_HelicalSpring")
    bpy.context.scene.collection.children.link(col)

    obj = _create_gn_host_object("Rig_HelicalSpring", col, materials["steel-rod"])
    ng = bpy.data.node_groups.new("PVL_GN_HelicalSpring", "GeometryNodeTree")
    ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    s_len = ng.interface.new_socket(name="Length", in_out="INPUT", socket_type="NodeSocketFloat")
    s_len.default_value = 0.115
    s_len.min_value = 0.03
    s_rad = ng.interface.new_socket(name="CoilRadius", in_out="INPUT", socket_type="NodeSocketFloat")
    s_rad.default_value = 0.016
    s_rad.min_value = 0.004
    s_turns = ng.interface.new_socket(name="Turns", in_out="INPUT", socket_type="NodeSocketFloat")
    s_turns.default_value = 7.5
    s_turns.min_value = 2.0
    s_wire = ng.interface.new_socket(name="WireRadius", in_out="INPUT", socket_type="NodeSocketFloat")
    s_wire.default_value = 0.0021
    s_wire.min_value = 0.0005
    s_mat = ng.interface.new_socket(name="Material", in_out="INPUT", socket_type="NodeSocketMaterial")
    s_mat.default_value = materials["steel-rod"]

    n_in = ng.nodes.new("NodeGroupInput")
    n_out = ng.nodes.new("NodeGroupOutput")

    # Spiral height = max(0.01, Length - 2 * WireRadius) so total Z span stays exact and grounded at z = 0
    two_r = ng.nodes.new("ShaderNodeMath")
    two_r.operation = "MULTIPLY"
    two_r.inputs[1].default_value = 2.0
    ng.links.new(n_in.outputs["WireRadius"], two_r.inputs[0])

    net_h = ng.nodes.new("ShaderNodeMath")
    net_h.operation = "SUBTRACT"
    ng.links.new(n_in.outputs["Length"], net_h.inputs[0])
    ng.links.new(two_r.outputs["Value"], net_h.inputs[1])

    spiral = ng.nodes.new("GeometryNodeCurveSpiral")
    spiral.inputs["Resolution"].default_value = 24
    ng.links.new(n_in.outputs["Turns"], spiral.inputs["Rotations"])
    ng.links.new(n_in.outputs["CoilRadius"], spiral.inputs["Start Radius"])
    ng.links.new(n_in.outputs["CoilRadius"], spiral.inputs["End Radius"])
    ng.links.new(net_h.outputs["Value"], spiral.inputs["Height"])

    profile = ng.nodes.new("GeometryNodeCurvePrimitiveCircle")
    profile.inputs["Resolution"].default_value = 12
    ng.links.new(n_in.outputs["WireRadius"], profile.inputs["Radius"])

    c2m = ng.nodes.new("GeometryNodeCurveToMesh")
    c2m.inputs["Fill Caps"].default_value = True
    ng.links.new(spiral.outputs["Curve"], c2m.inputs["Curve"])
    ng.links.new(profile.outputs["Curve"], c2m.inputs["Profile Curve"])

    # Triangulate n-gon end-caps only (vertex_count > 4) so zero smooth n-gons exist
    tri_mesh = _triangulate_ngons(ng, c2m.outputs["Mesh"])

    lift_vec = ng.nodes.new("ShaderNodeCombineXYZ")
    ng.links.new(n_in.outputs["WireRadius"], lift_vec.inputs["Z"])

    xform = ng.nodes.new("GeometryNodeTransform")
    ng.links.new(tri_mesh, xform.inputs["Geometry"])
    ng.links.new(lift_vec.outputs["Vector"], xform.inputs["Translation"])

    final_geom = _add_gn_uv_and_material(ng, xform.outputs["Geometry"], n_in.outputs["Material"])
    ng.links.new(final_geom, n_out.inputs["Geometry"])

    mod = obj.modifiers.new(name="PVL_HelicalSpring_GN", type="NODES")
    mod.node_group = ng

    mark_asset(
        col,
        "Rigs",
        "Parametric Geometry Nodes Hooke's Law helical spring (constant wire radius while varying Length/Turns).",
        ["rig", "geometry-nodes", "mechanics", "spring", "metric"],
    )
    return col


def create_catenary_lead_rig_collection(materials: dict):
    """Parametric Geometry Nodes sagging laboratory test lead between two terminals."""
    col = bpy.data.collections.new("PVL_Rig_CatenaryLead")
    bpy.context.scene.collection.children.link(col)

    obj = _create_gn_host_object("Rig_CatenaryLead", col, materials["copper"])
    ng = bpy.data.node_groups.new("PVL_GN_CatenaryLead", "GeometryNodeTree")
    ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    s_span = ng.interface.new_socket(name="Span", in_out="INPUT", socket_type="NodeSocketFloat")
    s_span.default_value = 0.22
    s_span.min_value = 0.05
    s_h = ng.interface.new_socket(name="AnchorHeight", in_out="INPUT", socket_type="NodeSocketFloat")
    s_h.default_value = 0.032
    s_h.min_value = 0.005
    s_sag = ng.interface.new_socket(name="Sag", in_out="INPUT", socket_type="NodeSocketFloat")
    s_sag.default_value = 0.0296
    s_sag.min_value = 0.0
    s_wire = ng.interface.new_socket(name="WireRadius", in_out="INPUT", socket_type="NodeSocketFloat")
    s_wire.default_value = 0.0024
    s_wire.min_value = 0.0008
    s_mat = ng.interface.new_socket(name="Material", in_out="INPUT", socket_type="NodeSocketMaterial")
    s_mat.default_value = materials["copper"]

    n_in = ng.nodes.new("NodeGroupInput")
    n_out = ng.nodes.new("NodeGroupOutput")

    half_span = ng.nodes.new("ShaderNodeMath")
    half_span.operation = "MULTIPLY"
    half_span.inputs[1].default_value = 0.5
    ng.links.new(n_in.outputs["Span"], half_span.inputs[0])

    neg_half = ng.nodes.new("ShaderNodeMath")
    neg_half.operation = "MULTIPLY"
    neg_half.inputs[1].default_value = -1.0
    ng.links.new(half_span.outputs["Value"], neg_half.inputs[0])

    # Quadratic Bezier midpoint Z = AnchorHeight - 2 * Sag => curve trough at exactly AnchorHeight - Sag
    two_sag = ng.nodes.new("ShaderNodeMath")
    two_sag.operation = "MULTIPLY"
    two_sag.inputs[1].default_value = 2.0
    ng.links.new(n_in.outputs["Sag"], two_sag.inputs[0])

    mid_z = ng.nodes.new("ShaderNodeMath")
    mid_z.operation = "SUBTRACT"
    ng.links.new(n_in.outputs["AnchorHeight"], mid_z.inputs[0])
    ng.links.new(two_sag.outputs["Value"], mid_z.inputs[1])

    start_pt = ng.nodes.new("ShaderNodeCombineXYZ")
    ng.links.new(neg_half.outputs["Value"], start_pt.inputs["X"])
    ng.links.new(n_in.outputs["AnchorHeight"], start_pt.inputs["Z"])

    mid_pt = ng.nodes.new("ShaderNodeCombineXYZ")
    ng.links.new(mid_z.outputs["Value"], mid_pt.inputs["Z"])

    end_pt = ng.nodes.new("ShaderNodeCombineXYZ")
    ng.links.new(half_span.outputs["Value"], end_pt.inputs["X"])
    ng.links.new(n_in.outputs["AnchorHeight"], end_pt.inputs["Z"])

    bez = ng.nodes.new("GeometryNodeCurveQuadraticBezier")
    bez.inputs["Resolution"].default_value = 32
    ng.links.new(start_pt.outputs["Vector"], bez.inputs["Start"])
    ng.links.new(mid_pt.outputs["Vector"], bez.inputs["Middle"])
    ng.links.new(end_pt.outputs["Vector"], bez.inputs["End"])

    profile = ng.nodes.new("GeometryNodeCurvePrimitiveCircle")
    profile.inputs["Resolution"].default_value = 12
    ng.links.new(n_in.outputs["WireRadius"], profile.inputs["Radius"])

    c2m = ng.nodes.new("GeometryNodeCurveToMesh")
    c2m.inputs["Fill Caps"].default_value = True
    ng.links.new(bez.outputs["Curve"], c2m.inputs["Curve"])
    ng.links.new(profile.outputs["Curve"], c2m.inputs["Profile Curve"])

    tri_mesh = _triangulate_ngons(ng, c2m.outputs["Mesh"])

    final_geom = _add_gn_uv_and_material(ng, tri_mesh, n_in.outputs["Material"])
    ng.links.new(final_geom, n_out.inputs["Geometry"])

    mod = obj.modifiers.new(name="PVL_CatenaryLead_GN", type="NODES")
    mod.node_group = ng

    mark_asset(
        col,
        "Rigs",
        "Parametric Geometry Nodes laboratory jumper lead with realistic gravity sag touching lab bench at z = 0.",
        ["rig", "geometry-nodes", "electricity", "wire", "catenary", "metric"],
    )
    return col


def compute_collection_bounds(col) -> dict:
    xs, ys, zs = [], [], []
    mesh_count = 0
    all_have_uv = True
    smooth_ngons = 0
    rig_modifiers = 0
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in col.objects:
        if obj.type != "MESH":
            continue
        mesh_count += 1
        rig_modifiers += sum(1 for m in obj.modifiers if m.type == "NODES" and m.node_group is not None)
        eval_obj = obj.evaluated_get(depsgraph)
        eval_mesh = eval_obj.to_mesh()
        try:
            has_uv_layer = len(eval_mesh.uv_layers) > 0 or any(
                attr.name == "UVMap" for attr in eval_mesh.attributes
            )
            if not has_uv_layer:
                all_have_uv = False
            smooth_ngons += sum(1 for p in eval_mesh.polygons if p.use_smooth and len(p.vertices) > 4)
            for v in eval_mesh.vertices:
                world_pt = eval_obj.matrix_world @ v.co
                xs.append(world_pt.x)
                ys.append(world_pt.y)
                zs.append(world_pt.z)
        finally:
            eval_obj.to_mesh_clear()
    if mesh_count == 0 or not xs:
        return {
            "meshCount": 0,
            "hasUv": True,
            "smoothNgons": 0,
            "rigModifiers": rig_modifiers,
            "sizeMeters": [0.0, 0.0, 0.0],
            "minZ": 0.0,
        }
    return {
        "meshCount": mesh_count,
        "hasUv": all_have_uv,
        "smoothNgons": smooth_ngons,
        "rigModifiers": rig_modifiers,
        "sizeMeters": [
            round(max(xs) - min(xs), 4),
            round(max(ys) - min(ys), 4),
            round(max(zs) - min(zs), 4),
        ],
        "minZ": round(min(zs), 4),
    }


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items]:
        scene.view_settings.view_transform = "AgX"

    write_catalog_file()
    registry = load_physical_materials_registry()

    built_materials: dict = {}
    material_records = []
    for mat_id, spec in registry["materials"].items():
        mat = create_principled_material(bpy, mat_id, registry=registry)
        mark_asset(
            mat,
            "Materials",
            f"{spec['label']} — {spec['sourceNote']}",
            ["pbr", spec["category"], mat_id],
        )
        built_materials[mat_id] = mat
        material_records.append(
            {
                "id": mat_id,
                "blenderName": mat.name,
                "category": spec["category"],
                "baseColor": spec["baseColor"],
                "metallic": float(spec["metallic"]),
                "roughness": float(spec["roughness"]),
                "ior": float(spec["ior"]),
                "coatWeight": float(spec["coatWeight"]),
                "coatRoughness": float(spec["coatRoughness"]),
                "transmission": float(spec["transmission"]),
                "thicknessMeters": float(spec["thicknessMeters"]),
                "dispersion": float(spec.get("dispersion", 0.0)),
                "subsurfaceWeight": float(spec.get("subsurfaceWeight", 0.0)),
                "backfaceCulling": bool(mat.use_backface_culling),
                "catalogId": CATALOGS["Materials"][0],
            }
        )

    collections = [
        ("Studio", create_studio_rig_collection(built_materials)),
        ("Apparatus", create_binding_post_collection(built_materials)),
        ("Apparatus", create_convex_lens_collection(built_materials)),
        ("Apparatus", create_universal_base_collection(built_materials)),
        ("Apparatus", create_meter_body_collection(built_materials)),
        ("Apparatus", create_knife_switch_collection(built_materials)),
        ("Apparatus", create_battery_holder_collection(built_materials)),
        ("Apparatus", create_optical_rail_collection(built_materials)),
        ("Rigs", create_vector_arrow_rig_collection(built_materials)),
        ("Rigs", create_helical_spring_rig_collection(built_materials)),
        ("Rigs", create_catenary_lead_rig_collection(built_materials)),
    ]

    bpy.context.view_layer.update()

    collection_records = []
    for cat_key, col in collections:
        bounds = compute_collection_bounds(col)
        if not bounds["hasUv"]:
            raise RuntimeError(f"Asset collection {col.name} contains mesh without UVMap")
        if bounds["smoothNgons"] > 0:
            raise RuntimeError(f"Asset collection {col.name} has {bounds['smoothNgons']} smooth n-gon caps")
        collection_records.append(
            {
                "name": col.name,
                "catalog": cat_key,
                "catalogId": CATALOGS[cat_key][0],
                "objectCount": len(col.objects),
                "meshCount": bounds["meshCount"],
                "rigModifiers": bounds["rigModifiers"],
                "hasUv": bounds["hasUv"],
                "smoothNgons": bounds["smoothNgons"],
                "sizeMeters": bounds["sizeMeters"],
                "minZ": bounds["minZ"],
            }
        )

    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    blend_sha256 = hashlib.sha256(BLEND_PATH.read_bytes()).hexdigest()

    manifest = {
        "schemaVersion": "1.2",
        "generator": "tools/blender/build_lab_asset_library.py",
        "blenderVersion": bpy.app.version_string,
        "unitScale": "1 unit = 1 meter",
        "materialsRegistry": "src/design/physicalMaterials.json",
        "license": ATTRIBUTION["licenses"]["content"]["name"],
        "copyright": ATTRIBUTION["licenses"]["assetCopyright"],
        "author": ATTRIBUTION["author"]["metaAuthor"],
        "blendFile": "assets/library/lab_kit.blend",
        "blendSha256": blend_sha256,
        "blendSizeBytes": BLEND_PATH.stat().st_size,
        "catalogFile": "assets/library/blender_assets.cats.txt",
        "catalogs": {k: {"uuid": v[0], "path": v[1]} for k, v in CATALOGS.items()},
        "materials": material_records,
        "collections": collection_records,
    }
    SOURCE_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"[lab-library] Built {BLEND_PATH.relative_to(ROOT)} "
        f"({len(material_records)} materials, {len(collection_records)} collections, "
        f"{manifest['blendSizeBytes']} bytes)"
    )


if __name__ == "__main__":
    main()
