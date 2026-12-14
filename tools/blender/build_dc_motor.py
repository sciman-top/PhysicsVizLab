"""Build the 3D high-fidelity junior-high physics DC motor GLB (Blender 4.5 LTS).

Coordinate contract (glTF export auto-converts Blender Z-up -> Three.js Y-up):
    (x, y, z)_three  <->  (x, -z, y)_blender

So in Blender:
    +X = Right (Right stator magnet pole)
    -Y = Front (Commutator, brushes, DC power block — faces viewer in Three.js +Z)
    +Z = Up    (Vertical equilibrium plane — Three.js +Y)

At theta = 0 (exported rest pose):
    - Red coil arm sits at TOP    (+Z_blender / +Y_three)
    - Blue coil arm sits at BOTTOM (-Z_blender / -Y_three)
    - Red commutator half-ring centers at TOP (+Z_blender), Blue at BOTTOM (-Z_blender)
    - The two insulating gaps sit directly at -X and +X (aligned with left/right brushes!)
    - Three.js drives the rotor with a single exact line: `rotor.rotation.z = -theta`
      matching `src/domain/dc-motor.ts` (`x = R*sin(theta), y = R*cos(theta)`).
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
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import (  # noqa: E402
    create_principled_material,
    hex_to_linear_rgba,
    load_physical_materials_registry,
)


ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "assets" / "models" / "dc-motor"
BLEND_PATH = OUT_DIR / "dc-motor.blend"
GLB_PATH = OUT_DIR / "dc-motor.glb"
SOURCE_PATH = OUT_DIR / "dc-motor.source.json"

# ---------------------------------------------------------------------------
# Single-source geometric dimensions (Three.js units; Y-up -> Blender Z-up)
# ---------------------------------------------------------------------------
COIL_RADIUS = 0.88
COIL_HALF_LEN = 0.92          # z in [-0.92, +0.92]
COIL_WIRE_RADIUS = 0.064
LEAD_AXIS_OFFSET = 0.315      # radial distance of front leads (flush against outer rim of insulator sleeve)

SHAFT_RADIUS = 0.105
SHAFT_Z_BACK = -1.48
SHAFT_Z_FRONT = 2.90

COMM_Z_START = 1.92
COMM_Z_END = 2.52
COMM_Z_CENTER = 0.5 * (COMM_Z_START + COMM_Z_END)  # 2.22
COMM_OUTER_RADIUS = 0.42
COMM_INNER_RADIUS = 0.265
COMM_GAP_RAD = 0.13           # matches COMMUTATOR_DEAD_ZONE = 0.12

INSULATOR_OUTER_RADIUS = 0.268  # flush press-fit against COMM_INNER_RADIUS (0.265)
INSULATOR_INNER_RADIUS = 0.104  # flush press-fit onto SHAFT_RADIUS (0.105)

MAGNET_INNER_RADIUS = 1.24    # air gap to coil outer (0.944) = 0.296
MAGNET_OUTER_X = 2.08
MAGNET_HALF_HEIGHT = 1.04
MAGNET_HALF_DEPTH = 1.04      # z in [-1.04, +1.04]

BRUSH_GAP = -0.002
BRUSH_INNER_X = COMM_OUTER_RADIUS + BRUSH_GAP      # 0.418 (presses flush against commutator)
BRUSH_LEN = 0.30
BRUSH_HEIGHT = 0.28
BRUSH_DEPTH = 0.36
BRUSH_HOLDER_OUTER_X = 0.96

FOOT_BOTTOM_Y = -1.52         # Three.js y = -1.52 -> Blender z = -1.52

POWER_Z = 3.44
POWER_Y = -1.24
POWER_HALF_W = 1.06
POWER_TERM_X = 0.78
POWER_TERM_Y = -0.96


def to_blender(x: float, y: float, z: float) -> Vector:
    """Map Three.js (x, y, z) to Blender (x, -z, y)."""
    return Vector((x, -z, y))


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
    ):
        for item in list(pool):
            if item.users == 0:
                pool.remove(item)


def ensure_uv_box(obj: bpy.types.Object, scale: float = 0.45) -> None:
    if obj.type != "MESH" or not obj.data.polygons:
        return
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        nx, ny, nz = abs(poly.normal.x), abs(poly.normal.y), abs(poly.normal.z)
        for loop_idx in poly.loop_indices:
            v = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
            if nx >= ny and nx >= nz:
                u, w = v.y * scale + 0.5, v.z * scale + 0.5
            elif ny >= nx and ny >= nz:
                u, w = v.x * scale + 0.5, v.z * scale + 0.5
            else:
                u, w = v.x * scale + 0.5, v.y * scale + 0.5
            uv_layer[loop_idx].uv = (u, w)


def apply_bevel_and_weighted_normal(
    obj: bpy.types.Object,
    bevel_width: float = 0.018,
    segments: int = 2,
    use_weighted: bool = True,
) -> None:
    """Industrial hard-surface polish: micro-bevel + weighted normals."""
    bpy.context.view_layer.objects.active = obj
    if bevel_width > 0:
        bev = obj.modifiers.new(name="Bevel", type="BEVEL")
        bev.width = bevel_width
        bev.segments = segments
        bev.limit_method = "ANGLE"
        bev.angle_limit = math.radians(32.0)
        bev.harden_normals = False
        bpy.ops.object.modifier_apply(modifier=bev.name)

    mesh = obj.data
    for poly in mesh.polygons:
        poly.use_smooth = True

    if use_weighted:
        wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
        wn.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier=wn.name)


def make_material(
    name: str,
    hex_color: str,
    metallic: float,
    roughness: float,
    coat: float = 0.0,
    coat_roughness: float = 0.15,
    image_tex: bpy.types.Image | None = None,
    mr_image: bpy.types.Image | None = None,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    assert bsdf is not None

    r = int(hex_color[1:3], 16) / 255.0
    g = int(hex_color[3:5], 16) / 255.0
    b = int(hex_color[5:7], 16) / 255.0

    def srgb_to_lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    lin = (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), 1.0)
    bsdf.inputs["Base Color"].default_value = lin
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.5
    if coat > 0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_roughness

    if image_tex is not None:
        tex_node = nt.nodes.new("ShaderNodeTexImage")
        tex_node.image = image_tex
        nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

    if mr_image is not None:
        mr_node = nt.nodes.new("ShaderNodeTexImage")
        mr_node.image = mr_image
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(mr_node.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    return mat


def create_brushed_lamination_texture() -> bpy.types.Image:
    """Create a tiny 128x128 procedural silicon-steel lamination texture packed in GLB."""
    w, h = 128, 128
    img = bpy.data.images.new("SiliconSteel_Lamination", width=w, height=h, alpha=False)
    pixels = [0.0] * (w * h * 4)
    for y in range(h):
        # Fine axial lamination stripes + subtle brushed variation
        stripe = 0.86 + 0.14 * math.sin((y / h) * math.pi * 24.0)
        for x in range(w):
            grain = 0.96 + 0.04 * math.sin(x * 0.7 + y * 0.13)
            v = stripe * grain
            # Steel blue-gray tint
            idx = (y * w + x) * 4
            pixels[idx + 0] = min(1.0, 0.34 * v)
            pixels[idx + 1] = min(1.0, 0.39 * v)
            pixels[idx + 2] = min(1.0, 0.47 * v)
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.pack()
    return img


def link_mesh(
    name: str,
    bm: bmesh.types.BMesh,
    mat: bpy.types.Material,
    parent: bpy.types.Object | None = None,
    bevel: float = 0.0,
    bevel_segments: int = 2,
    weighted: bool = True,
    uv_scale: float = 0.45,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent

    if bevel > 0 or weighted:
        apply_bevel_and_weighted_normal(obj, bevel_width=bevel, segments=bevel_segments, use_weighted=weighted)
    else:
        for poly in obj.data.polygons:
            poly.use_smooth = True

    ensure_uv_box(obj, scale=uv_scale)
    return obj


def make_empty(name: str, parent: bpy.types.Object | None = None) -> bpy.types.Object:
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def add_cylinder_y(
    bm: bmesh.types.BMesh,
    radius: float,
    y_min: float,
    y_max: float,
    segments: int = 32,
    cx: float = 0.0,
    cz: float = 0.0,
) -> None:
    """Create a cylinder aligned along Blender Y-axis (Three.js Z-axis)."""
    length = y_max - y_min
    center = Vector((cx, 0.5 * (y_min + y_max), cz))
    rot = Matrix.Rotation(math.radians(90.0), 4, "X")
    mat = Matrix.Translation(center) @ rot
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=mat,
    )


def add_box(
    bm: bmesh.types.BMesh,
    center: Vector,
    size: tuple[float, float, float],
) -> None:
    sx, sy, sz = size
    mat = Matrix.Translation(center) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.create_cube(bm, size=1.0, matrix=mat)


def add_tube_along_points(
    bm: bmesh.types.BMesh,
    points: list[Vector],
    radius: float,
    sides: int = 14,
) -> None:
    """Sweep a smooth circular tube along a 3D polyline with rounded miter frames."""
    rings: list[list[bmesh.types.BMVert]] = []
    prev_n: Vector | None = None
    for i, pt in enumerate(points):
        if i == 0:
            t = (points[1] - points[0]).normalized()
        elif i == len(points) - 1:
            t = (points[-1] - points[-2]).normalized()
        else:
            t1 = (points[i] - points[i - 1]).normalized()
            t2 = (points[i + 1] - points[i]).normalized()
            t = (t1 + t2)
            t = t.normalized() if t.length > 1e-6 else t1

        if prev_n is None:
            ref = Vector((1.0, 0.0, 0.0)) if abs(t.x) < 0.9 else Vector((0.0, 1.0, 0.0))
            n = t.cross(ref).normalized()
        else:
            n = (prev_n - t * prev_n.dot(t))
            n = n.normalized() if n.length > 1e-6 else t.cross(Vector((0.0, 0.0, 1.0))).normalized()
        b = t.cross(n).normalized()
        prev_n = n

        ring: list[bmesh.types.BMVert] = []
        for s in range(sides):
            ang = (2.0 * math.pi * s) / sides
            offset = (n * math.cos(ang) + b * math.sin(ang)) * radius
            ring.append(bm.verts.new(pt + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r1 = rings[i]
        r2 = rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((r1[s], r1[sn], r2[sn], r2[s]))

    # Cap ends (split cap edges so flat cap normals never bleed into smooth cylinder walls)
    cap_start = bm.faces.new(list(reversed(rings[0])))
    cap_end = bm.faces.new(rings[-1])
    cap_edges = list(cap_start.edges) + list(cap_end.edges)
    bmesh.ops.split_edges(bm, edges=cap_edges)


def fillet_polyline(points: list[Vector], radius: float, arc_steps: int = 5) -> list[Vector]:
    """Insert smooth rounded corners into a 3D polyline."""
    if len(points) < 3:
        return points
    out: list[Vector] = [points[0]]
    for i in range(1, len(points) - 1):
        p_prev = points[i - 1]
        p_curr = points[i]
        p_next = points[i + 1]
        v1 = p_prev - p_curr
        v2 = p_next - p_curr
        l1, l2 = v1.length, v2.length
        r = min(radius, l1 * 0.42, l2 * 0.42)
        if r < 1e-4:
            out.append(p_curr)
            continue
        p_start = p_curr + v1.normalized() * r
        p_end = p_curr + v2.normalized() * r
        for step in range(arc_steps + 1):
            u = step / arc_steps
            # Quadratic Bezier corner fillet
            pt = (1 - u) ** 2 * p_start + 2 * (1 - u) * u * p_curr + u ** 2 * p_end
            out.append(pt)
    out.append(points[-1])
    return out


def build_concave_magnet(
    name: str,
    side: int,  # -1 = Left, +1 = Right
    mat: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Build a concave-pole stator magnet block extruded along Blender Y (Three.js Z)."""
    bm = bmesh.new()
    arc_steps = 20
    y_back = MAGNET_HALF_DEPTH     # Three.js z = -1.04 -> Blender y = +1.04
    y_front = -MAGNET_HALF_DEPTH   # Three.js z = +1.04 -> Blender y = -1.04

    profile_2d: list[tuple[float, float]] = []
    # Inner concave circular arc from bottom to top
    for i in range(arc_steps + 1):
        z_val = -MAGNET_HALF_HEIGHT + (2.0 * MAGNET_HALF_HEIGHT) * (i / arc_steps)
        x_curve = side * math.sqrt(max(0.0, MAGNET_INNER_RADIUS ** 2 - z_val ** 2))
        profile_2d.append((x_curve, z_val))
    # Outer vertical back face (top -> bottom)
    profile_2d.append((side * MAGNET_OUTER_X, MAGNET_HALF_HEIGHT))
    profile_2d.append((side * MAGNET_OUTER_X, -MAGNET_HALF_HEIGHT))

    if side < 0:
        profile_2d.reverse()

    front_verts = [bm.verts.new((x, y_front, z)) for (x, z) in profile_2d]
    back_verts = [bm.verts.new((x, y_back, z)) for (x, z) in profile_2d]

    bm.faces.new(front_verts)
    bm.faces.new(list(reversed(back_verts)))
    n = len(profile_2d)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((front_verts[i], back_verts[i], back_verts[ni], front_verts[ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat, parent=parent, bevel=0.026, bevel_segments=2, weighted=True, uv_scale=0.32)


def build_commutator_half(
    name: str,
    center_angle: float,  # 0.0 = Top (+Z_blender), pi = Bottom (-Z_blender)
    mat: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Build a solid cylindrical half-ring commutator segment with radial riser tab."""
    bm = bmesh.new()
    steps = 22
    a_start = center_angle - math.pi / 2.0 + COMM_GAP_RAD
    a_end = center_angle + math.pi / 2.0 - COMM_GAP_RAD
    # Blender Y = -Three.js Z
    y_back = -COMM_Z_START
    y_front = -COMM_Z_END

    outer_b: list[bmesh.types.BMVert] = []
    outer_f: list[bmesh.types.BMVert] = []
    inner_b: list[bmesh.types.BMVert] = []
    inner_f: list[bmesh.types.BMVert] = []

    for i in range(steps + 1):
        a = a_start + (a_end - a_start) * (i / steps)
        sx, cz = math.sin(a), math.cos(a)
        outer_b.append(bm.verts.new((COMM_OUTER_RADIUS * sx, y_back, COMM_OUTER_RADIUS * cz)))
        outer_f.append(bm.verts.new((COMM_OUTER_RADIUS * sx, y_front, COMM_OUTER_RADIUS * cz)))
        inner_b.append(bm.verts.new((COMM_INNER_RADIUS * sx, y_back, COMM_INNER_RADIUS * cz)))
        inner_f.append(bm.verts.new((COMM_INNER_RADIUS * sx, y_front, COMM_INNER_RADIUS * cz)))

    for i in range(steps):
        bm.faces.new((outer_b[i], outer_b[i + 1], outer_f[i + 1], outer_f[i]))
        bm.faces.new((inner_f[i], inner_f[i + 1], inner_b[i + 1], inner_b[i]))
        bm.faces.new((outer_b[i], inner_b[i], inner_b[i + 1], outer_b[i + 1]))
        bm.faces.new((outer_f[i + 1], inner_f[i + 1], inner_f[i], outer_f[i]))

    # Cut end caps at the two insulating gaps
    bm.faces.new((outer_b[0], outer_f[0], inner_f[0], inner_b[0]))
    bm.faces.new((outer_f[-1], outer_b[-1], inner_b[-1], inner_f[-1]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat, parent=parent, bevel=0.012, bevel_segments=2, weighted=True, uv_scale=0.6)


def build_helical_spring(
    name: str,
    x_inner: float,
    x_outer: float,
    y_pos: float,
    z_pos: float,
    coil_radius: float,
    wire_radius: float,
    turns: int,
    mat: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    bm = bmesh.new()
    samples = turns * 14
    pts: list[Vector] = []
    for i in range(samples + 1):
        u = i / samples
        ang = u * turns * 2.0 * math.pi
        x = x_inner + (x_outer - x_inner) * u
        y = y_pos + coil_radius * math.cos(ang)
        z = z_pos + coil_radius * math.sin(ang)
        pts.append(Vector((x, y, z)))
    add_tube_along_points(bm, pts, radius=wire_radius, sides=8)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat, parent=parent, bevel=0.0, weighted=False, uv_scale=0.8)


def build_binding_post(
    name: str,
    center_three: tuple[float, float, float],
    mat_brass: bpy.types.Material,
    mat_collar: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Knurled brass laboratory binding post oriented vertically (+Z_blender / +Y_three)."""
    cx, cy, cz = to_blender(*center_three)
    bm = bmesh.new()
    # Base hex/cylinder collar
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=16,
        radius1=0.095,
        radius2=0.088,
        depth=0.07,
        matrix=Matrix.Translation((cx, cy, cz - 0.04)),
    )
    # Threaded shaft + thumb nut
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=16,
        radius1=0.055,
        radius2=0.055,
        depth=0.14,
        matrix=Matrix.Translation((cx, cy, cz + 0.05)),
    )
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=12,
        radius1=0.095,
        radius2=0.092,
        depth=0.09,
        matrix=Matrix.Translation((cx, cy, cz + 0.13)),
    )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return link_mesh(name, bm, mat_brass, parent=parent, bevel=0.008, bevel_segments=1, weighted=True, uv_scale=0.9)


def make_teaching_material(
    name: str,
    teaching_hex: str,
    physics_id: str,
    registry: dict,
) -> bpy.types.Material:
    """Teaching-encoded variant of a registry material (docs/04: 颜色是教学编码).

    PBR physics (metallic/roughness/coat/IOR) comes from the shared registry
    entry; only the base color is overridden with the declared teaching color,
    e.g. the red/blue coil halves and commutator rings that must stay visually
    distinguishable while shading like real lacquered copper.
    """
    mat = create_principled_material(bpy, physics_id, blender_name=name, registry=registry)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(teaching_hex)
    mat["pvl_teaching_base_color"] = teaching_hex
    return mat


def build_dc_motor() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    reset_scene()

    # Materials from the shared physical registry (src/design/physicalMaterials.json),
    # AgX + studioLookDev IBL; per-entry teaching-color overrides are declared explicitly.
    reg = load_physical_materials_registry()
    mat_pole_south = create_principled_material(bpy, "magnet-south", blender_name="Pole_South_Blue", registry=reg)
    mat_pole_north = create_principled_material(bpy, "magnet-north", blender_name="Pole_North_Red", registry=reg)
    mat_coil_red = make_teaching_material("Coil_Red_Copper", "#ef4444", "copper", reg)
    mat_coil_blue = make_teaching_material("Coil_Blue_Copper", "#3b82f6", "copper", reg)
    mat_comm_red = make_teaching_material("Commutator_Red_Copper", "#f97316", "copper", reg)
    mat_comm_blue = make_teaching_material("Commutator_Blue_Copper", "#2563eb", "copper", reg)
    mat_insulator = create_principled_material(bpy, "bakelite", blender_name="Bakelite_Insulator", registry=reg)
    mat_shaft = create_principled_material(bpy, "steel-rod", blender_name="Stainless_Shaft", registry=reg)
    mat_brush_carbon = create_principled_material(bpy, "graphite", blender_name="Graphite_Brush", registry=reg)
    mat_brush_brass = create_principled_material(bpy, "brass", blender_name="Brass_Holder", registry=reg)
    mat_spring_steel = create_principled_material(bpy, "steel-rod", blender_name="Spring_Steel", registry=reg)
    mat_base_cast = create_principled_material(bpy, "cast-iron", blender_name="LabBase_CastIron", registry=reg)
    mat_bearing = create_principled_material(bpy, "brass", blender_name="Bearing_Bronze", registry=reg)
    mat_power_body = create_principled_material(bpy, "lab-bench", blender_name="PowerPack_Slate", registry=reg)

    # Root hierarchy
    root = make_empty("DCMotor_Root")
    stator_group = make_empty("Stator_Assembly", root)
    rotor_group = make_empty("Rotor_Assembly", root)
    comm_group = make_empty("Commutator_Assembly", rotor_group)
    brushes_group = make_empty("Brushes_Assembly", root)
    power_group = make_empty("PowerSupply_Assembly", root)

    # -----------------------------------------------------------------------
    # 1. Stator Magnets (Left = South default, Right = North default)
    # -----------------------------------------------------------------------
    build_concave_magnet("Magnet_Left", -1, mat_pole_south, stator_group)
    build_concave_magnet("Magnet_Right", +1, mat_pole_north, stator_group)

    # Low-profile laboratory base & magnet cradles + shaft pedestals
    bm_base = bmesh.new()
    # Left & Right magnet cradle blocks resting on FOOT_BOTTOM_Y
    for side in (-1, 1):
        cradle_h = (-MAGNET_HALF_HEIGHT) - FOOT_BOTTOM_Y  # 0.48
        add_box(
            bm_base,
            Vector((side * 1.64, 0.0, FOOT_BOTTOM_Y + cradle_h * 0.5)),
            (0.84, MAGNET_HALF_DEPTH * 1.72, cradle_h),
        )
    # Slim cross tie-bar connecting the two magnet cradles beneath the rotor
    tie_h = 0.14
    add_box(
        bm_base,
        Vector((0.0, 0.0, FOOT_BOTTOM_Y + tie_h * 0.5)),
        (3.96, 1.56, tie_h),
    )
    # Rear shaft bearing pedestal (z_three = -1.32 -> y_blender = +1.32)
    rear_y = 1.32
    rear_ped_h = (0.0 - 0.14) - FOOT_BOTTOM_Y
    add_box(
        bm_base,
        Vector((0.0, rear_y, FOOT_BOTTOM_Y + rear_ped_h * 0.5)),
        (0.32, 0.22, rear_ped_h),
    )
    # Rear tie extension
    add_box(
        bm_base,
        Vector((0.0, 0.96, FOOT_BOTTOM_Y + tie_h * 0.5)),
        (0.54, 0.96, tie_h),
    )
    # Front bearing support at the front shaft tip (z_three = +2.74 -> y_blender = -2.74)
    # Placed ahead of the commutator so the coil and its leads rotate 360° completely unobstructed!
    mid_y = -2.74
    mid_ped_h = (0.0 - 0.15) - FOOT_BOTTOM_Y
    add_box(
        bm_base,
        Vector((0.0, mid_y, FOOT_BOTTOM_Y + mid_ped_h * 0.5)),
        (0.28, 0.18, mid_ped_h),
    )
    add_box(
        bm_base,
        Vector((0.0, -1.74, FOOT_BOTTOM_Y + tie_h * 0.5)),
        (0.50, 2.20, tie_h),
    )
    bmesh.ops.recalc_face_normals(bm_base, faces=bm_base.faces)
    link_mesh("Lab_Base_Cradle", bm_base, mat_base_cast, parent=stator_group, bevel=0.018, bevel_segments=2)

    # Bronze bearing rings at rear and mid-front pedestals
    bm_bear = bmesh.new()
    for y_b in (rear_y, mid_y):
        add_cylinder_y(bm_bear, radius=0.185, y_min=y_b - 0.11, y_max=y_b + 0.11, segments=24)
    bmesh.ops.recalc_face_normals(bm_bear, faces=bm_bear.faces)
    link_mesh("Shaft_Bearings", bm_bear, mat_bearing, parent=stator_group, bevel=0.012, bevel_segments=2)

    # -----------------------------------------------------------------------
    # 2. Rotor Assembly (Origin strictly at (0, 0, 0) on rotation axis!)
    # -----------------------------------------------------------------------
    # 2a. Stainless steel shaft
    bm_shaft = bmesh.new()
    add_cylinder_y(bm_shaft, radius=SHAFT_RADIUS, y_min=-SHAFT_Z_FRONT, y_max=-SHAFT_Z_BACK, segments=28)
    bmesh.ops.recalc_face_normals(bm_shaft, faces=bm_shaft.faces)
    link_mesh("Rotor_Shaft", bm_shaft, mat_shaft, parent=rotor_group, bevel=0.010, bevel_segments=1)

    # Shaft end rotation index key (subtle dark marker bar on front tip so spin is obvious)
    bm_key = bmesh.new()
    add_box(bm_key, Vector((0.0, -SHAFT_Z_FRONT - 0.015, SHAFT_RADIUS * 0.55)), (0.045, 0.04, 0.09))
    bmesh.ops.recalc_face_normals(bm_key, faces=bm_key.faces)
    link_mesh("Rotor_Shaft_Index", bm_key, mat_insulator, parent=rotor_group, bevel=0.005, bevel_segments=1)

    # 2b. Rectangular 3D coil (Red half = TOP +Z_blender at theta=0, Blue half = BOTTOM -Z_blender)
    # No bulky iron core block — leaves the clean central shaft and full coil silhouette 100% unobstructed.
    # Three.js z in [-COIL_HALF_LEN, +COIL_HALF_LEN] -> Blender y in [-COIL_HALF_LEN, +COIL_HALF_LEN]
    y_coil_back = COIL_HALF_LEN      # Three.js z = -0.92
    y_coil_front = -COIL_HALF_LEN    # Three.js z = +0.92
    y_lead_tip = -COMM_Z_START - 0.04  # clean straight axial lead tip (no ugly hook when commutator hidden!)

    red_pts = fillet_polyline([
        Vector((0.0, y_coil_back, 0.0)),
        Vector((0.0, y_coil_back, COIL_RADIUS)),
        Vector((0.0, y_coil_front, COIL_RADIUS)),
        Vector((0.0, y_coil_front, LEAD_AXIS_OFFSET)),
        Vector((0.0, y_lead_tip, LEAD_AXIS_OFFSET)),
    ], radius=0.11, arc_steps=5)
    bm_red = bmesh.new()
    add_tube_along_points(bm_red, red_pts, radius=COIL_WIRE_RADIUS, sides=16)
    bmesh.ops.recalc_face_normals(bm_red, faces=bm_red.faces)
    link_mesh("Coil_Red", bm_red, mat_coil_red, parent=rotor_group, bevel=0.0, weighted=False, uv_scale=0.6)

    blue_pts = fillet_polyline([
        Vector((0.0, y_coil_back, 0.0)),
        Vector((0.0, y_coil_back, -COIL_RADIUS)),
        Vector((0.0, y_coil_front, -COIL_RADIUS)),
        Vector((0.0, y_coil_front, -LEAD_AXIS_OFFSET)),
        Vector((0.0, y_lead_tip, -LEAD_AXIS_OFFSET)),
    ], radius=0.11, arc_steps=5)
    bm_blue = bmesh.new()
    add_tube_along_points(bm_blue, blue_pts, radius=COIL_WIRE_RADIUS, sides=16)
    bmesh.ops.recalc_face_normals(bm_blue, faces=bm_blue.faces)
    link_mesh("Coil_Blue", bm_blue, mat_coil_blue, parent=rotor_group, bevel=0.0, weighted=False, uv_scale=0.6)

    # Extended coil leads for non-commutator modes (hidden when commutator is installed)
    # Multi-ring smooth taper from COIL_WIRE_RADIUS (0.064) down to external wire radius (0.048)
    # with open inner ring so vertex normals match Coil_Red/Coil_Blue seamlessly (no shading seam).
    nocomm_group = make_empty("NoComm_Lead_Ext", rotor_group)
    y_ext_tip = -2.54
    ext_rings = [
        (y_lead_tip, COIL_WIRE_RADIUS),
        (-2.00, COIL_WIRE_RADIUS),
        (-2.36, COIL_WIRE_RADIUS),
        (-2.40, COIL_WIRE_RADIUS),
        (-2.47, 0.056),
        (y_ext_tip, 0.048),
    ]
    for ext_name, sign, ext_mat in (
        ("Coil_Lead_Ext_Red", +1.0, mat_coil_red),
        ("Coil_Lead_Ext_Blue", -1.0, mat_coil_blue),
    ):
        bm_ext = bmesh.new()
        sides = 16
        ring_verts = []
        z_c = sign * LEAD_AXIS_OFFSET
        for y_val, r_val in ext_rings:
            ring = [
                bm_ext.verts.new((
                    r_val * math.cos(2.0 * math.pi * k / sides),
                    y_val,
                    z_c + r_val * math.sin(2.0 * math.pi * k / sides),
                ))
                for k in range(sides)
            ]
            ring_verts.append(ring)
        for ri in range(len(ring_verts) - 1):
            r0, r1 = ring_verts[ri], ring_verts[ri + 1]
            for k in range(sides):
                nk = (k + 1) % sides
                bm_ext.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
        # Rounded dome cap at the front tip
        tip_center = bm_ext.verts.new((0.0, y_ext_tip - 0.018, z_c))
        last_ring = ring_verts[-1]
        for k in range(sides):
            nk = (k + 1) % sides
            bm_ext.faces.new((last_ring[k], last_ring[nk], tip_center))
        bmesh.ops.recalc_face_normals(bm_ext, faces=bm_ext.faces)
        link_mesh(ext_name, bm_ext, ext_mat, parent=nocomm_group, bevel=0.0, weighted=False, uv_scale=0.6)

    # Radial riser lugs live inside Commutator_Assembly so they only appear when commutator is installed
    riser_z_mid = (COMM_INNER_RADIUS + COMM_OUTER_RADIUS) * 0.5
    for r_name, sign, r_mat in (
        ("Commutator_Riser_Red", +1.0, mat_comm_red),
        ("Commutator_Riser_Blue", -1.0, mat_comm_blue),
    ):
        bm_riser = bmesh.new()
        add_tube_along_points(
            bm_riser,
            [
                Vector((0.0, y_lead_tip, sign * LEAD_AXIS_OFFSET)),
                Vector((0.0, y_lead_tip, sign * riser_z_mid)),
            ],
            radius=COIL_WIRE_RADIUS * 0.92,
            sides=14,
        )
        bmesh.ops.recalc_face_normals(bm_riser, faces=bm_riser.faces)
        link_mesh(r_name, bm_riser, r_mat, parent=comm_group, bevel=0.0, weighted=False, uv_scale=0.6)

    # 2d. Commutator insulating bushing (hollow tube separating copper rings from steel shaft!)
    bm_ins = bmesh.new()
    ins_steps = 32
    y_ib = -COMM_Z_START + 0.03
    y_if = -COMM_Z_END - 0.03
    ob, of, ib, inf = [], [], [], []
    for i in range(ins_steps):
        a = (2.0 * math.pi * i) / ins_steps
        sx, cz = math.sin(a), math.cos(a)
        ob.append(bm_ins.verts.new((INSULATOR_OUTER_RADIUS * sx, y_ib, INSULATOR_OUTER_RADIUS * cz)))
        of.append(bm_ins.verts.new((INSULATOR_OUTER_RADIUS * sx, y_if, INSULATOR_OUTER_RADIUS * cz)))
        ib.append(bm_ins.verts.new((INSULATOR_INNER_RADIUS * sx, y_ib, INSULATOR_INNER_RADIUS * cz)))
        inf.append(bm_ins.verts.new((INSULATOR_INNER_RADIUS * sx, y_if, INSULATOR_INNER_RADIUS * cz)))
    for i in range(ins_steps):
        ni = (i + 1) % ins_steps
        bm_ins.faces.new((ob[i], ob[ni], of[ni], of[i]))
        bm_ins.faces.new((inf[i], inf[ni], ib[ni], ib[i]))
        bm_ins.faces.new((ob[i], ib[i], ib[ni], ob[ni]))
        bm_ins.faces.new((of[ni], inf[ni], inf[i], of[i]))
    bmesh.ops.recalc_face_normals(bm_ins, faces=bm_ins.faces)
    # Parent to rotor_group so the insulating cylinder remains visible across all modes
    # and serves as the mounting sleeve for the coil lead ends even without the commutator rings.
    link_mesh("Commutator_Insulator", bm_ins, mat_insulator, parent=rotor_group, bevel=0.008, bevel_segments=1)

    # 2e. Split-ring copper commutator half-rings
    build_commutator_half("Commutator_Red", 0.0, mat_comm_red, comm_group)
    build_commutator_half("Commutator_Blue", math.pi, mat_comm_blue, comm_group)

    # -----------------------------------------------------------------------
    # 3. Stationary Carbon Brushes, Brass Holders, Springs & Binding Posts
    # -----------------------------------------------------------------------
    brush_y_blender = -COMM_Z_CENTER
    for side, suffix in ((-1, "Left"), (+1, "Right")):
        # Graphite carbon brush block
        bm_br = bmesh.new()
        br_cx = side * (BRUSH_INNER_X + BRUSH_LEN * 0.5)
        add_box(bm_br, Vector((br_cx, brush_y_blender, 0.0)), (BRUSH_LEN, BRUSH_DEPTH, BRUSH_HEIGHT))
        bmesh.ops.recalc_face_normals(bm_br, faces=bm_br.faces)
        link_mesh(f"Carbon_Brush_{suffix}", bm_br, mat_brush_carbon, parent=brushes_group, bevel=0.012, bevel_segments=2)

        # Brass brush holder sleeve (wraps outer portion of brush)
        bm_hold = bmesh.new()
        hold_inner = BRUSH_INNER_X + BRUSH_LEN * 0.45
        hold_len = BRUSH_HOLDER_OUTER_X - hold_inner
        hold_cx = side * (hold_inner + hold_len * 0.5)
        add_box(bm_hold, Vector((hold_cx, brush_y_blender, 0.0)), (hold_len, BRUSH_DEPTH + 0.07, BRUSH_HEIGHT + 0.07))
        bmesh.ops.recalc_face_normals(bm_hold, faces=bm_hold.faces)
        link_mesh(f"Brush_Holder_{suffix}", bm_hold, mat_brush_brass, parent=brushes_group, bevel=0.014, bevel_segments=2)

        # Visible helical compression spring behind holder
        build_helical_spring(
            f"Brush_Spring_{suffix}",
            x_inner=side * (BRUSH_HOLDER_OUTER_X + 0.01),
            x_outer=side * (BRUSH_HOLDER_OUTER_X + 0.28),
            y_pos=brush_y_blender,
            z_pos=0.0,
            coil_radius=0.075,
            wire_radius=0.018,
            turns=5,
            mat=mat_spring_steel,
            parent=brushes_group,
        )

        # Insulated support pillar down to lab bench
        bm_pil = bmesh.new()
        pil_x = side * (BRUSH_HOLDER_OUTER_X + 0.34)
        pil_top = 0.20
        pil_h = pil_top - FOOT_BOTTOM_Y
        add_box(bm_pil, Vector((pil_x, brush_y_blender, FOOT_BOTTOM_Y + pil_h * 0.5)), (0.18, 0.28, pil_h))
        # Foot pad
        add_box(bm_pil, Vector((pil_x, brush_y_blender, FOOT_BOTTOM_Y + 0.05)), (0.34, 0.44, 0.10))
        bmesh.ops.recalc_face_normals(bm_pil, faces=bm_pil.faces)
        link_mesh(f"Brush_Pillar_{suffix}", bm_pil, mat_base_cast, parent=brushes_group, bevel=0.014, bevel_segments=2)

        # Knurled brass binding post on top of pillar
        build_binding_post(
            f"Brush_Terminal_{suffix}",
            (pil_x, pil_top + 0.06, COMM_Z_CENTER),
            mat_brush_brass,
            mat_insulator,
            brushes_group,
        )

        # L-shaped brass busbar connecting the top binding post to the compression spring
        bm_bus = bmesh.new()
        bus_t = 0.024
        bus_depth = 0.20
        pil_inner_x = abs(pil_x) - 0.09
        # Vertical plate along the inner face of the insulated pillar (backing the spring)
        bus_v_top = pil_top + bus_t * 0.5
        bus_v_bot = -0.115
        bus_v_h = bus_v_top - bus_v_bot
        add_box(
            bm_bus,
            Vector((side * (pil_inner_x - bus_t * 0.35), brush_y_blender, bus_v_bot + bus_v_h * 0.5)),
            (bus_t, bus_depth, bus_v_h),
        )
        # Horizontal tab clamped under the binding post collar on top of the pillar
        bus_h_outer = abs(pil_x) + 0.06
        bus_h_inner = pil_inner_x - bus_t * 0.85
        bus_h_w = bus_h_outer - bus_h_inner
        add_box(
            bm_bus,
            Vector((side * (bus_h_inner + bus_h_w * 0.5), brush_y_blender, pil_top + bus_t * 0.2)),
            (bus_h_w, bus_depth, bus_t),
        )
        bmesh.ops.recalc_face_normals(bm_bus, faces=bm_bus.faces)
        link_mesh(f"Brush_Busbar_{suffix}", bm_bus, mat_brush_brass, parent=brushes_group, bevel=0.005, bevel_segments=1)

    # -----------------------------------------------------------------------
    # 4. 3D Laboratory DC Power Supply Block (front-lower foreground)
    # -----------------------------------------------------------------------
    # Fail-closed: load version-controlled front-panel texture containing the
    # integrated maker nameplate directly on `PowerSupply_Housing` (primary mesh).
    power_front_png = ROOT / "assets" / "nameplates" / "dc-motor-power-front.png"
    power_front_orm_png = ROOT / "assets" / "nameplates" / "dc-motor-power-front-orm.png"
    if not power_front_png.exists() or not power_front_orm_png.exists():
        raise FileNotFoundError(
            f"Missing required DC motor power-panel texture(s): {power_front_png}, {power_front_orm_png}. "
            "Run `python tools/models/render-nameplates.py` first."
        )
    power_front_img = bpy.data.images.load(str(power_front_png))
    power_front_img.name = "DC_Motor_PowerFront_Nameplate"
    power_front_img.colorspace_settings.name = "sRGB"
    power_front_img.pack()
    power_front_orm_img = bpy.data.images.load(str(power_front_orm_png))
    power_front_orm_img.name = "DC_Motor_PowerFront_ORM"
    power_front_orm_img.colorspace_settings.name = "Non-Color"
    power_front_orm_img.pack()
    mat_power_housing = make_material(
        "PowerSupply_Housing_Mat",
        "#ffffff",
        metallic=0.45,
        roughness=0.34,
        image_tex=power_front_img,
        mr_image=power_front_orm_img,
    )

    bm_pwr = bmesh.new()
    pwr_w = POWER_HALF_W * 2.0
    pwr_d = 0.58
    pwr_h = (-0.98) - FOOT_BOTTOM_Y  # 0.54
    pwr_cy = -POWER_Z
    pwr_cz = FOOT_BOTTOM_Y + pwr_h * 0.5
    add_box(bm_pwr, Vector((0.0, pwr_cy, pwr_cz)), (pwr_w, pwr_d, pwr_h))
    bmesh.ops.recalc_face_normals(bm_pwr, faces=bm_pwr.faces)
    pwr_obj = link_mesh("PowerSupply_Housing", bm_pwr, mat_power_housing, parent=power_group, bevel=0.022, bevel_segments=2)

    # Map front face (-Y in Blender / +Z in Three.js) across full integrated panel texture
    # and map all other faces onto the clean brushed-slate left margin so the nameplate
    # appears crisply on the front face as part of the housing itself.
    pwr_mesh = pwr_obj.data
    if not pwr_mesh.uv_layers:
        pwr_mesh.uv_layers.new(name="UVMap")
    uv_layer = pwr_mesh.uv_layers.active.data
    for poly in pwr_mesh.polygons:
        is_front = poly.normal.y < -0.75
        for loop_idx in poly.loop_indices:
            v = pwr_mesh.vertices[pwr_mesh.loops[loop_idx].vertex_index].co
            if is_front:
                u = max(0.0, min(1.0, v.x / pwr_w + 0.5))
                w = max(0.0, min(1.0, (v.z - FOOT_BOTTOM_Y) / pwr_h))
                uv_layer[loop_idx].uv = (u, w)
            else:
                uv_layer[loop_idx].uv = (0.08, 0.5)

    # Left/Right polarity accent plates on front of power block (flush outside central nameplate)
    for side, suffix, mat_p in ((-1, "Left", mat_pole_north), (+1, "Right", mat_pole_south)):
        bm_pl = bmesh.new()
        add_box(
            bm_pl,
            Vector((side * POWER_TERM_X, -POWER_Z - 0.292, FOOT_BOTTOM_Y + pwr_h * 0.52)),
            (0.28, 0.025, 0.28),
        )
        bmesh.ops.recalc_face_normals(bm_pl, faces=bm_pl.faces)
        link_mesh(f"Power_PolarityPlate_{suffix}", bm_pl, mat_p, parent=power_group, bevel=0.006, bevel_segments=1)

        build_binding_post(
            f"Power_Terminal_{suffix}",
            (side * POWER_TERM_X, POWER_TERM_Y, POWER_Z),
            mat_brush_brass,
            mat_insulator,
            power_group,
        )

    # -----------------------------------------------------------------------
    # Export .blend, .glb and single-source JSON contract
    # -----------------------------------------------------------------------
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
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_copyright=asset_copyright,
    )

    brush_term_x = BRUSH_HOLDER_OUTER_X + 0.34
    source_manifest = {
        "schemaVersion": "1.0",
        "sceneId": "electricity.dc-motor",
        "copyright": asset_copyright,
        "attributionMaterials": ["PowerSupply_Housing_Mat"],
        "nameplateSources": [
            "assets/nameplates/dc-motor-power-front.png",
            "assets/nameplates/dc-motor-power-front-orm.png",
        ],
        "glb": "assets/models/dc-motor/dc-motor.glb",
        "blend": "assets/models/dc-motor/dc-motor.blend",
        "blenderVersion": ".".join(str(x) for x in bpy.app.version),
        "coordinateSystem": "threejs-y-up (X=right, Y=up, Z=front)",
        "coilRadius": COIL_RADIUS,
        "coilHalfLength": COIL_HALF_LEN,
        "coilWireRadius": COIL_WIRE_RADIUS,
        "leadAxisOffset": LEAD_AXIS_OFFSET,
        "shaftRadius": SHAFT_RADIUS,
        "commZStart": COMM_Z_START,
        "commZEnd": COMM_Z_END,
        "commZCenter": COMM_Z_CENTER,
        "commOuterRadius": COMM_OUTER_RADIUS,
        "commInnerRadius": COMM_INNER_RADIUS,
        "commGapRad": COMM_GAP_RAD,
        "insulatorOuterRadius": INSULATOR_OUTER_RADIUS,
        "insulatorInnerRadius": INSULATOR_INNER_RADIUS,
        "magnetInnerRadius": MAGNET_INNER_RADIUS,
        "magnetOuterX": MAGNET_OUTER_X,
        "magnetHalfHeight": MAGNET_HALF_HEIGHT,
        "magnetHalfDepth": MAGNET_HALF_DEPTH,
        "brushInnerX": BRUSH_INNER_X,
        "powerZ": POWER_Z,
        "brushTerminalThree": {
            "left": [-brush_term_x, 0.36, COMM_Z_CENTER],
            "right": [brush_term_x, 0.36, COMM_Z_CENTER],
        },
        "powerTerminalThree": {
            "left": [-POWER_TERM_X, POWER_TERM_Y + 0.14, POWER_Z],
            "right": [POWER_TERM_X, POWER_TERM_Y + 0.14, POWER_Z],
        },
        "footBottomY": FOOT_BOTTOM_Y,
        "stableNodeNames": {
            "root": "DCMotor_Root",
            "stator": "Stator_Assembly",
            "magnetLeft": "Magnet_Left",
            "magnetRight": "Magnet_Right",
            "baseCradle": "Lab_Base_Cradle",
            "shaftBearings": "Shaft_Bearings",
            "rotor": "Rotor_Assembly",
            "shaft": "Rotor_Shaft",
            "shaftIndex": "Rotor_Shaft_Index",
            "coilRed": "Coil_Red",
            "coilBlue": "Coil_Blue",
            "noCommLeadExtGroup": "NoComm_Lead_Ext",
            "commutatorGroup": "Commutator_Assembly",
            "commutatorInsulator": "Commutator_Insulator",
            "commutatorRed": "Commutator_Red",
            "commutatorBlue": "Commutator_Blue",
            "brushesGroup": "Brushes_Assembly",
            "brushLeft": "Carbon_Brush_Left",
            "brushRight": "Carbon_Brush_Right",
            "brushPillarLeft": "Brush_Pillar_Left",
            "brushPillarRight": "Brush_Pillar_Right",
            "powerGroup": "PowerSupply_Assembly",
            "powerHousing": "PowerSupply_Housing",
            "powerPlateLeft": "Power_PolarityPlate_Left",
            "powerPlateRight": "Power_PolarityPlate_Right",
        },
    }
    SOURCE_PATH.write_text(json.dumps(source_manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[DC_MOTOR_3D] Exported {GLB_PATH} ({GLB_PATH.stat().st_size} bytes)")


if __name__ == "__main__":
    build_dc_motor()
