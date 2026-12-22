"""Build the 3D high-fidelity junior-high physics Magnetic Field apparatus GLB (Blender 4.5 LTS).

CAD-grade hard-surface geometry:
  1. BarMagnet_Assembly       — Single seamless beveled rectangular Alnico bar (N red at -X, S blue at +X,
                                zero center seam/collar, crisp flat faces with micro-chamfered edges,
                                front-only 3D embossed N/S letters)
  2. HorseshoeMagnet_Assembly — Single seamless flat-sided rectangular U-shaped Alnico magnet
                                (flat rectangular straight arms smoothly transitioning into 40-segment U-bend
                                with zero shading seam, crisp micro-bevels, painted N-red / S-blue pole faces
                                — NEVER bare steel — front-only 3D embossed N/S letters)
  3. CompassProbe_Assembly    — Compact 3D gimballed magnetic compass probe (N red tip at +Z, S blue at -Z,
                                satin brass ring & pivot cap)

Coordinate contract (glTF export auto-converts Blender Z-up -> Three.js Y-up):
    (x, y, z)_three  <->  (x, -z, y)_blender
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import create_principled_material  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "assets" / "models" / "magnetic-field"
BLEND_PATH = OUT_DIR / "magnetic-field.blend"
GLB_PATH = OUT_DIR / "magnetic-field.glb"
SOURCE_PATH = OUT_DIR / "magnetic-field.source.json"

# Single-source dimensions matching src/domain/magneticField.ts
BAR_HALF_LEN = 1.60
BAR_HALF_H = 0.34
BAR_HALF_D = 0.34
BAR_BEVEL = 0.032

HS_TIP_X = -1.25
HS_BEND_X = 0.32
HS_ARM_Y = 0.72
HS_HALF_T = 0.24
HS_HALF_D = 0.28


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


def set_smooth_with_sharp_edges(obj: bpy.types.Object, angle_deg: float = 28.0) -> None:
    """Keep flat machined faces dead-flat while shading bevel arcs silky-smooth via Weighted Normals."""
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

    # Area-weighted normals keep large flat faces optically flat while rolling highlights across bevels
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
    smooth_angle: float | None = 28.0,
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
    if smooth_angle is not None:
        set_smooth_with_sharp_edges(obj, smooth_angle)
    ensure_uv_box(obj)
    return obj


def make_rounded_rect_profile(half_w: float, half_d: float, radius: float, corner_segs: int = 3) -> list[tuple[float, float]]:
    """Crisp flat-sided rectangular cross-section with small multi-segment micro-fillets on the 4 corners."""
    pts: list[tuple[float, float]] = []
    corners = [
        (half_w - radius, -half_d + radius, -math.pi * 0.5, 0.0),
        (half_w - radius, half_d - radius, 0.0, math.pi * 0.5),
        (-half_w + radius, half_d - radius, math.pi * 0.5, math.pi),
        (-half_w + radius, -half_d + radius, math.pi, math.pi * 1.5),
    ]
    for cx, cy, a0, a1 in corners:
        for s in range(corner_segs + 1):
            t = s / corner_segs
            ang = a0 + (a1 - a0) * t
            pts.append((cx + radius * math.cos(ang), cy + radius * math.sin(ang)))
    return pts


def build_seamless_bar_magnet(
    name: str,
    mat_north: bpy.types.Material,
    mat_south: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Single seamless beveled rectangular bar with flush N/S material split at x = 0 (zero center seam)."""
    bm = bmesh.new()
    profile = make_rounded_rect_profile(BAR_HALF_H, BAR_HALF_D, radius=BAR_BEVEL, corner_segs=5)
    n_prof = len(profile)

    # X slices from -BAR_HALF_LEN to +BAR_HALF_LEN with 2-step micro-fillet end chamfers and exact x = 0 split
    e_ch = 0.028
    xs = [
        (-BAR_HALF_LEN, 0.935),
        (-BAR_HALF_LEN + e_ch * 0.42, 0.982),
        (-BAR_HALF_LEN + e_ch, 1.0),
        (0.0, 1.0),
        (BAR_HALF_LEN - e_ch, 1.0),
        (BAR_HALF_LEN - e_ch * 0.42, 0.982),
        (BAR_HALF_LEN, 0.935),
    ]

    rings: list[list[bmesh.types.BMVert]] = []
    for x_val, scale in xs:
        ring: list[bmesh.types.BMVert] = []
        for py, pz in profile:
            ring.append(bm.verts.new(to_blender(x_val, py * scale, pz * scale)))
        rings.append(ring)

    # Side quads: material 0 (N red) for x < 0, material 1 (S blue) for x > 0
    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        mid_x = 0.5 * (xs[r_idx][0] + xs[r_idx + 1][0])
        mat_idx = 0 if mid_x < 0.0 else 1
        for j in range(n_prof):
            jn = (j + 1) % n_prof
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            f.material_index = mat_idx

    # End caps
    f_left = bm.faces.new(list(reversed(rings[0])))
    f_left.material_index = 0
    f_right = bm.faces.new(list(rings[-1]))
    f_right.material_index = 1

    return link_mesh_object(name, bm, [mat_north, mat_south], parent, smooth_angle=26.0)


def build_seamless_horseshoe_magnet(
    name: str,
    mat_north: bpy.types.Material,
    mat_south: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Single seamless flat-sided rectangular U-magnet with smooth 36-step bend & crisp micro-bevels."""
    bm = bmesh.new()
    profile = make_rounded_rect_profile(HS_HALF_T, HS_HALF_D, radius=0.026, corner_segs=5)
    n_prof = len(profile)

    # Spine runs continuously:
    #   bottom arm (S): x = tipX -> bendCenterX at y = -armY
    #   semicircular bend: phi = -PI/2 -> +PI/2 (even 40 steps, exact split at phi = 0!)
    #   top arm (N): x = bendCenterX -> tipX at y = +armY
    spine: list[tuple[Vector, Vector, float]] = []  # (pos_three, normal_xy, y_sign_for_mat)
    arm_steps = 12
    bend_half_steps = 20  # 40 total bend steps; index at phi=0 splits S and N cleanly

    # Bottom arm (S)
    for i in range(arm_steps):
        t = i / arm_steps
        px = HS_TIP_X + (HS_BEND_X - HS_TIP_X) * t
        spine.append((Vector((px, -HS_ARM_Y, 0.0)), Vector((0.0, -1.0, 0.0)), -1.0))

    # Lower bend (phi: -PI/2 -> 0)
    for i in range(bend_half_steps):
        t = i / bend_half_steps
        phi = -math.pi * 0.5 + (math.pi * 0.5) * t
        px = HS_BEND_X + HS_ARM_Y * math.cos(phi)
        py = HS_ARM_Y * math.sin(phi)
        spine.append((Vector((px, py, 0.0)), Vector((math.cos(phi), math.sin(phi), 0.0)), -1.0))

    # Exact midpoint (phi = 0)
    spine.append((Vector((HS_BEND_X + HS_ARM_Y, 0.0, 0.0)), Vector((1.0, 0.0, 0.0)), 0.0))

    # Upper bend (phi: 0 -> +PI/2)
    for i in range(1, bend_half_steps + 1):
        t = i / bend_half_steps
        phi = (math.pi * 0.5) * t
        px = HS_BEND_X + HS_ARM_Y * math.cos(phi)
        py = HS_ARM_Y * math.sin(phi)
        spine.append((Vector((px, py, 0.0)), Vector((math.cos(phi), math.sin(phi), 0.0)), +1.0))

    # Top arm (N)
    for i in range(1, arm_steps + 1):
        t = i / arm_steps
        px = HS_BEND_X + (HS_TIP_X - HS_BEND_X) * t
        spine.append((Vector((px, HS_ARM_Y, 0.0)), Vector((0.0, 1.0, 0.0)), +1.0))

    rings: list[list[bmesh.types.BMVert]] = []
    for pos, normal_xy, _ in spine:
        ring: list[bmesh.types.BMVert] = []
        for u, v in profile:
            p_three = Vector((
                pos.x + normal_xy.x * u,
                pos.y + normal_xy.y * u,
                v,
            ))
            ring.append(bm.verts.new(to_blender(p_three.x, p_three.y, p_three.z)))
        rings.append(ring)

    # Connect rings smoothly with zero seam; assign mat 0 (N red) for y > 0, mat 1 (S blue) for y < 0
    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        mid_y = 0.5 * (spine[r_idx][0].y + spine[r_idx + 1][0].y)
        mat_idx = 0 if mid_y >= 0.0 else 1
        for j in range(n_prof):
            jn = (j + 1) % n_prof
            f = bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
            f.material_index = mat_idx

    f_start = bm.faces.new(list(reversed(rings[0])))
    f_start.material_index = 1
    f_end = bm.faces.new(list(rings[-1]))
    f_end.material_index = 0

    # Low split angle (22 deg) keeps flat rectangular sides dead-flat while shading the 5-deg bend steps silky smooth!
    return link_mesh_object(name, bm, [mat_north, mat_south], parent, smooth_angle=22.0)


def create_beveled_box(
    name: str,
    center_three: tuple[float, float, float],
    size_three: tuple[float, float, float],
    bevel: float,
    material: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    bm = bmesh.new()
    sx, sy, sz = size_three
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sz, sy), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=bevel,
            offset_type="OFFSET",
            segments=3,
            profile=0.55,
            affect="EDGES",
            clamp_overlap=True,
        )
    cx, cy, cz = center_three
    bmesh.ops.translate(bm, vec=to_blender(cx, cy, cz), verts=bm.verts)
    return link_mesh_object(name, bm, [material], parent, smooth_angle=26.0)


def create_3d_letter(
    name: str,
    text: str,
    size: float,
    extrude: float,
    location_three: tuple[float, float, float],
    euler_blender_deg: tuple[float, float, float],
    material: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    curve = bpy.data.curves.new(name=f"{name}_Curve", type="FONT")
    curve.body = text
    curve.size = size
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = extrude
    curve.bevel_depth = 0.011
    curve.bevel_resolution = 4
    curve.resolution_u = 12

    temp_obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(temp_obj)
    temp_obj.location = to_blender(*location_three)
    temp_obj.rotation_euler = Euler([math.radians(a) for a in euler_blender_deg], "XYZ")

    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = temp_obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(eval_obj)
    mesh.name = name

    bpy.data.objects.remove(temp_obj, do_unlink=True)
    bpy.data.curves.remove(curve, do_unlink=True)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = to_blender(*location_three)
    obj.rotation_euler = Euler([math.radians(a) for a in euler_blender_deg], "XYZ")
    obj.data.materials.append(material)
    obj.parent = parent
    ensure_uv_box(obj, scale=1.2)
    return obj


def build_compass_needle_half(
    name: str,
    sign_z: float,
    material: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Crisp faceted 3D diamond half-needle with beveled center ridge pointing along +Z or -Z."""
    bm = bmesh.new()
    tip = bm.verts.new(to_blender(0.0, 0.0, sign_z * 0.37))
    shoulder_z = sign_z * 0.075
    s_left = bm.verts.new(to_blender(-0.076, 0.0, shoulder_z))
    s_right = bm.verts.new(to_blender(0.076, 0.0, shoulder_z))
    s_top = bm.verts.new(to_blender(0.0, 0.042, shoulder_z))
    s_bot = bm.verts.new(to_blender(0.0, -0.042, shoulder_z))

    b_left = bm.verts.new(to_blender(-0.068, 0.0, 0.0))
    b_right = bm.verts.new(to_blender(0.068, 0.0, 0.0))
    b_top = bm.verts.new(to_blender(0.0, 0.046, 0.0))
    b_bot = bm.verts.new(to_blender(0.0, -0.046, 0.0))

    # Tapered front pyramid to tip
    bm.faces.new((tip, s_right, s_top))
    bm.faces.new((tip, s_top, s_left))
    bm.faces.new((tip, s_left, s_bot))
    bm.faces.new((tip, s_bot, s_right))
    # Mid-body collar back to pivot axis
    bm.faces.new((s_right, b_right, b_top, s_top))
    bm.faces.new((s_top, b_top, b_left, s_left))
    bm.faces.new((s_left, b_left, b_bot, s_bot))
    bm.faces.new((s_bot, b_bot, b_right, s_right))
    # Back cap at z = 0
    bm.faces.new((b_top, b_right, b_bot, b_left))

    return link_mesh_object(name, bm, [material], parent, smooth_angle=22.0)


def create_nameplate_material(name: str, image_path: Path) -> bpy.types.Material:
    if not image_path.exists():
        raise FileNotFoundError(f"Missing required attribution nameplate texture: {image_path}")
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    img_node = nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(str(image_path), check_existing=True)
    img.colorspace_settings.name = "sRGB"
    img_node.image = img
    nt.links.new(img_node.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 0.55
    bsdf.inputs["Roughness"].default_value = 0.34
    mat.use_backface_culling = True
    return mat


def create_front_plaque(
    name: str,
    center_three: tuple[float, float, float],
    width: float,
    height: float,
    material: bpy.types.Material,
    parent: bpy.types.Object,
) -> bpy.types.Object:
    """Create a flush-mounted etched metallic attribution plaque facing +Z in Three.js with exact [0,1] UVs."""
    bm = bmesh.new()
    cx, cy, cz = center_three
    hw, hh = width * 0.5, height * 0.5
    v0 = bm.verts.new(to_blender(cx - hw, cy - hh, cz))
    v1 = bm.verts.new(to_blender(cx + hw, cy - hh, cz))
    v2 = bm.verts.new(to_blender(cx + hw, cy + hh, cz))
    v3 = bm.verts.new(to_blender(cx - hw, cy + hh, cz))
    face = bm.faces.new((v0, v1, v2, v3))

    uv_layer = bm.loops.layers.uv.new("UVMap")
    uvs = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)]
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(material)
    obj.parent = parent
    return obj


def attach_ao_texture_to_material(
    mat: bpy.types.Material,
    ao_img: bpy.types.Image,
    uv_layer_name: str = "AO_UV",
) -> None:
    """Wire a baked ambient occlusion map into the glTF Material Output Occlusion slot on TEXCOORD_1."""
    if not mat.use_nodes or not mat.node_tree:
        return
    nt = mat.node_tree

    # Standard Blender glTF 2.0 addon recognizes a node group named "glTF Material Output"
    # with an input socket named "Occlusion".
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


def bake_assembly_ao_atlas(
    assemblies: list[bpy.types.Object],
    target_meshes: list[bpy.types.Object],
    materials_to_wire: list[bpy.types.Material],
    size: int = 1024,
    samples: int = 24,
) -> bpy.types.Image:
    """Bake crevice & contact AO across separated magnet assemblies into a single packed 1K atlas on AO_UV."""
    # 1. Temporarily separate assemblies so Bar and Horseshoe never occlude each other during baking
    saved_locs = {asm: asm.location.copy() for asm in assemblies}
    for idx, asm in enumerate(assemblies):
        asm.location = Vector((0.0, idx * 12.0, 0.0))

    # 2. Ensure every target mesh has a clean non-overlapping AO_UV (TEXCOORD_1) packed together
    bpy.ops.object.select_all(action="DESELECT")
    for obj in target_meshes:
        if obj.type != "MESH":
            continue
        if "AO_UV" not in obj.data.uv_layers:
            obj.data.uv_layers.new(name="AO_UV")
        obj.data.uv_layers.active = obj.data.uv_layers["AO_UV"]
        obj.select_set(True)

    bpy.context.view_layer.objects.active = target_meshes[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.018)
    bpy.ops.uv.pack_islands(margin=0.015)
    bpy.ops.object.mode_set(mode="OBJECT")

    # 3. Create linear Non-Color image for Cycles AO bake
    ao_img = bpy.data.images.new(name="MagneticField_Baked_AO", width=size, height=size, alpha=False)
    ao_img.colorspace_settings.name = "Non-Color"
    ao_img.generated_color = (1.0, 1.0, 1.0, 1.0)

    # Wire AO image into each shared material and select the image node as active bake target
    for mat in materials_to_wire:
        attach_ao_texture_to_material(mat, ao_img, uv_layer_name="AO_UV")
        nt = mat.node_tree
        tex_node = nt.nodes.get("Baked_AO_Tex")
        if tex_node is not None:
            for n in nt.nodes:
                n.select = False
            tex_node.select = True
            nt.nodes.active = tex_node

    # 4. Configure lightweight CPU Cycles AO bake
    scene = bpy.context.scene
    prev_engine = scene.render.engine
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.world = bpy.data.worlds.new("AO_Bake_World")
    scene.world.light_settings.distance = 0.55 if hasattr(scene.world, "light_settings") else 0.55
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = True

    bpy.ops.object.select_all(action="DESELECT")
    for obj in target_meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = target_meshes[0]
    bpy.ops.object.bake(type="AO")

    ao_img.pack()

    # 5. Restore assembly positions, active UV layer (UVMap for TEXCOORD_0) and render engine
    for asm, loc in saved_locs.items():
        asm.location = loc
    for obj in target_meshes:
        if obj.type == "MESH" and "UVMap" in obj.data.uv_layers:
            obj.data.uv_layers.active = obj.data.uv_layers["UVMap"]
    scene.render.engine = prev_engine
    return ao_img


def build_magnetic_field() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    reset_scene()

    bpy.context.scene.view_settings.view_transform = "AgX"

    mat_north = create_principled_material(bpy, "magnet-north", blender_name="Magnet_North_Mat")
    mat_south = create_principled_material(bpy, "magnet-south", blender_name="Magnet_South_Mat")
    mat_steel = create_principled_material(bpy, "steel-rod", blender_name="Magnet_Steel_Mat")
    mat_brass = create_principled_material(bpy, "brass", blender_name="Compass_Brass_Mat")
    mat_letter = create_principled_material(bpy, "porcelain", blender_name="Magnet_Letter_Mat")
    # Front-only attribution plaque: keeps concise 2-line display ("广州番禺王耀强" / "sciman逸居"),
    # distinct from the full 3-line corner stage watermark sourced from src/design/attribution.json.
    plaque_tex = ROOT / "assets" / "nameplates" / "magnetic-field-plaque.png"
    mat_plaque = create_nameplate_material("MagneticField_Plaque_Mat", plaque_tex)

    root = make_empty("MagneticField_Root")

    # -----------------------------------------------------------------------
    # 1. Seamless Bar Magnet (zero center collar, front-only 3D N/S letters + framed etched lab plaque)
    # -----------------------------------------------------------------------
    bar_group = make_empty("BarMagnet_Assembly", root)
    bar_body = build_seamless_bar_magnet("Bar_Magnet_Body", mat_north, mat_south, bar_group)
    create_3d_letter("Bar_Letter_N_Front", "N", 0.36, 0.018, (-1.05, 0.0, BAR_HALF_D + 0.005), (90, 0, 0), mat_letter, bar_group)
    create_3d_letter("Bar_Letter_S_Front", "S", 0.36, 0.018, (1.05, 0.0, BAR_HALF_D + 0.005), (90, 0, 0), mat_letter, bar_group)
    create_beveled_box(
        "Bar_Plaque_Frame",
        center_three=(0.0, -0.20, BAR_HALF_D + 0.002),
        size_three=(0.764, 0.214, 0.014),
        bevel=0.0045,
        material=mat_steel,
        parent=bar_group,
    )
    create_front_plaque("Bar_Attribution_Plaque", (0.0, -0.20, BAR_HALF_D + 0.010), 0.72, 0.18, mat_plaque, bar_group)
    # 4 corner micro-rivets on bar plaque frame for authentic lab hardware realism
    bm_bar_rivets = bmesh.new()
    for rx in (-0.362, 0.362):
        for ry in (-0.288, -0.112):
            ret = bmesh.ops.create_uvsphere(bm_bar_rivets, u_segments=12, v_segments=8, radius=0.009)
            bmesh.ops.scale(bm_bar_rivets, vec=(1.0, 0.45, 1.0), verts=ret["verts"])
            bmesh.ops.translate(bm_bar_rivets, vec=to_blender(rx, ry, BAR_HALF_D + 0.009), verts=ret["verts"])
    link_mesh_object("Bar_Plaque_Rivets", bm_bar_rivets, [mat_steel], bar_group, smooth_angle=55.0)

    # -----------------------------------------------------------------------
    # 2. Seamless Flat-Sided Horseshoe Magnet (zero bend crease, painted N-red / S-blue pole faces,
    #    front-only N/S + framed etched lab plaque)
    # -----------------------------------------------------------------------
    hs_group = make_empty("HorseshoeMagnet_Assembly", root)
    hs_body = build_seamless_horseshoe_magnet("Horseshoe_Magnet_Body", mat_north, mat_south, hs_group)

    # Beveled painted pole end caps flush at x = HS_TIP_X (INVARIANT: MUST stay N-red / S-blue, NEVER bare steel)
    hs_pole_n = create_beveled_box(
        "Horseshoe_PoleFace_N",
        center_three=(HS_TIP_X - 0.016, HS_ARM_Y, 0.0),
        size_three=(0.044, HS_HALF_T * 1.98, HS_HALF_D * 1.98),
        bevel=0.014,
        material=mat_north,
        parent=hs_group,
    )
    hs_pole_s = create_beveled_box(
        "Horseshoe_PoleFace_S",
        center_three=(HS_TIP_X - 0.016, -HS_ARM_Y, 0.0),
        size_three=(0.044, HS_HALF_T * 1.98, HS_HALF_D * 1.98),
        bevel=0.014,
        material=mat_south,
        parent=hs_group,
    )

    create_3d_letter("Horseshoe_Letter_N_Front", "N", 0.30, 0.018, (-0.72, HS_ARM_Y, HS_HALF_D + 0.005), (90, 0, 0), mat_letter, hs_group)
    create_3d_letter("Horseshoe_Letter_S_Front", "S", 0.30, 0.018, (-0.72, -HS_ARM_Y, HS_HALF_D + 0.005), (90, 0, 0), mat_letter, hs_group)
    create_beveled_box(
        "Horseshoe_Plaque_Frame",
        center_three=(0.04, -HS_ARM_Y, HS_HALF_D + 0.002),
        size_three=(0.660, 0.186, 0.014),
        bevel=0.0045,
        material=mat_steel,
        parent=hs_group,
    )
    create_front_plaque("Horseshoe_Attribution_Plaque", (0.04, -HS_ARM_Y, HS_HALF_D + 0.010), 0.62, 0.155, mat_plaque, hs_group)
    bm_hs_rivets = bmesh.new()
    for rx in (0.04 - 0.312, 0.04 + 0.312):
        for ry in (-HS_ARM_Y - 0.076, -HS_ARM_Y + 0.076):
            ret = bmesh.ops.create_uvsphere(bm_hs_rivets, u_segments=12, v_segments=8, radius=0.008)
            bmesh.ops.scale(bm_hs_rivets, vec=(1.0, 0.45, 1.0), verts=ret["verts"])
            bmesh.ops.translate(bm_hs_rivets, vec=to_blender(rx, ry, HS_HALF_D + 0.009), verts=ret["verts"])
    link_mesh_object("Horseshoe_Plaque_Rivets", bm_hs_rivets, [mat_steel], hs_group, smooth_angle=55.0)

    # -----------------------------------------------------------------------
    # 3. 3D Compass Probe Assembly (points along +Z in rest pose)
    # -----------------------------------------------------------------------
    compass_group = make_empty("CompassProbe_Assembly", root)
    build_compass_needle_half("Compass_Needle_N", +1.0, mat_north, compass_group)
    build_compass_needle_half("Compass_Needle_S", -1.0, mat_south, compass_group)

    # Two-tier stepped brass pivot bearing cap (collar + rounded jewel dome)
    bm_cap = bmesh.new()
    bmesh.ops.create_cone(
        bm_cap,
        cap_ends=True,
        cap_tris=False,
        segments=24,
        radius1=0.072,
        radius2=0.068,
        depth=0.102,
    )
    bmesh.ops.create_uvsphere(bm_cap, u_segments=24, v_segments=14, radius=0.052)
    link_mesh_object("Compass_Pivot_Cap", bm_cap, [mat_brass], compass_group, smooth_angle=52.0)

    # Smooth 48-seg brass gimbal ring with 18-seg tube profile & cardinal tick lugs
    bm_ring = bmesh.new()
    ring_r = 0.425
    tube_r = 0.025
    major_seg = 48
    minor_seg = 18
    ring_verts: list[list[bmesh.types.BMVert]] = []
    for i in range(major_seg):
        theta = (math.pi * 2.0) * (i / major_seg)
        ct, st = math.cos(theta), math.sin(theta)
        sub: list[bmesh.types.BMVert] = []
        for j in range(minor_seg):
            phi = (math.pi * 2.0) * (j / minor_seg)
            r_cur = ring_r + tube_r * math.cos(phi)
            p_three = (r_cur * ct, tube_r * math.sin(phi), r_cur * st)
            sub.append(bm_ring.verts.new(to_blender(*p_three)))
        ring_verts.append(sub)
    for i in range(major_seg):
        inext = (i + 1) % major_seg
        for j in range(minor_seg):
            jnext = (j + 1) % minor_seg
            bm_ring.faces.new((
                ring_verts[i][j],
                ring_verts[inext][j],
                ring_verts[inext][jnext],
                ring_verts[i][jnext],
            ))
    link_mesh_object("Compass_Gimbal_Ring", bm_ring, [mat_brass], compass_group, smooth_angle=68.0)

    # Cardinal + 30-degree instrument index ticks on inner gimbal ring for precision look
    for idx in range(12):
        ang = (math.pi * 2.0) * (idx / 12.0)
        is_cardinal = idx % 3 == 0
        sz = 0.028 if is_cardinal else 0.014
        thick_y = 0.026 if is_cardinal else 0.016
        radial_r = ring_r - (0.027 if is_cardinal else 0.022)
        tx = math.sin(ang) * radial_r
        tz = math.cos(ang) * radial_r
        create_beveled_box(
            f"Compass_Tick_{idx}",
            center_three=(tx, 0.0, tz),
            size_three=(sz, thick_y, sz),
            bevel=0.003,
            material=mat_steel if is_cardinal else mat_brass,
            parent=compass_group,
        )

    # Jewel pivot crown cap on top of brass bearing for authentic precision compass detail
    bm_jewel = bmesh.new()
    ret_j = bmesh.ops.create_uvsphere(bm_jewel, u_segments=16, v_segments=10, radius=0.022)
    bmesh.ops.scale(bm_jewel, vec=(1.0, 1.0, 0.58), verts=ret_j["verts"])
    bmesh.ops.translate(bm_jewel, vec=to_blender(0.0, 0.056, 0.0), verts=ret_j["verts"])
    link_mesh_object("Compass_Jewel_Cap", bm_jewel, [mat_steel], compass_group, smooth_angle=60.0)

    # Bake crevice & contact ambient occlusion across separated magnet assemblies onto TEXCOORD_1 (AO_UV)
    bake_assembly_ao_atlas(
        assemblies=[bar_group, hs_group, compass_group],
        target_meshes=[bar_body, hs_body, hs_pole_n, hs_pole_s],
        materials_to_wire=[mat_north, mat_south, mat_steel],
        size=1024,
        samples=24,
    )

    # -----------------------------------------------------------------------
    # Export .blend, .glb, and .source.json contract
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

    source_manifest = {
        "schemaVersion": "1.0",
        "sceneId": "electricity.magnetic-field",
        "copyright": asset_copyright,
        "attributionMaterials": ["MagneticField_Plaque_Mat", "Magnet_North_Mat", "Magnet_South_Mat"],
        "nameplateSources": ["assets/nameplates/magnetic-field-plaque.png"],
        "glb": "assets/models/magnetic-field/magnetic-field.glb",
        "blend": "assets/models/magnetic-field/magnetic-field.blend",
        "blenderVersion": ".".join(str(x) for x in bpy.app.version),
        "coordinateSystem": "threejs-y-up (X=right, Y=up, Z=front)",
        "barHalfLength": BAR_HALF_LEN,
        "barHalfHeight": BAR_HALF_H,
        "barHalfDepth": BAR_HALF_D,
        "horseshoeTipX": HS_TIP_X,
        "horseshoeBendCenterX": HS_BEND_X,
        "horseshoeArmY": HS_ARM_Y,
        "stableNodeNames": {
            "root": "MagneticField_Root",
            "barAssembly": "BarMagnet_Assembly",
            "barBody": "Bar_Magnet_Body",
            "horseshoeAssembly": "HorseshoeMagnet_Assembly",
            "horseshoeBody": "Horseshoe_Magnet_Body",
            "compassAssembly": "CompassProbe_Assembly",
            "compassNeedleN": "Compass_Needle_N",
            "compassNeedleS": "Compass_Needle_S",
            "compassRing": "Compass_Gimbal_Ring",
        },
    }
    SOURCE_PATH.write_text(json.dumps(source_manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"[MAGNETIC_FIELD_3D] Exported {GLB_PATH} ({GLB_PATH.stat().st_size} bytes)")


if __name__ == "__main__":
    build_magnetic_field()
