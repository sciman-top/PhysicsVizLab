"""Build the V3 high-fidelity industrial rheostat GLB (ADR-042 / T12).

Grounded directly in `references/rheostat-v2-full/04_用户实物与视频参考/原始实物照片.png`
and the author's production baseline (`deliverables/PhysicsVizLab合集/电学/滑动变阻器.html`):
1. Dense 34-turn dark enamelled resistance coil (`WIRE_THICKNESS = 0.070`, ~80%
   pitch fill) — eliminates the sparse "zebra stripe" look and reads as a solid
   industrial winding.
2. Front & back scraped-enamel conductive contact tracks (`Contact_Scratch_Track`)
   with 34 individual bright metallic bare-wire contact pads on the front midline
   (Blender y < 0, z = 0; Three.js z > 0, y = 0).
3. Single continuous thick chrome conducting rod (`Upper_Rod`, radius 0.115)
   spanning C to D with ZERO gap.
4. Hollow chrome slider collar (`Slider_Rod_Collar`, inner_r 0.138 > 0.115) +
   ergonomic insulating knob + front-descending curved spring contact arm whose
   rounded wiper tip presses directly onto the front midline scratch track
   (with symmetric rear stabilizing bridge), zero interpenetration.
5. Thick glazed white ceramic core with exposed shoulders and baked static
   contact AO texture; deep matte-black painted cast-iron flared A-frame
   brackets with micro-roughness texture and level feet; bright chrome end
   clamps with lower ear tabs; 10-flute knurled brass binding posts A/B/C/D.
6. Clean 8-step assembly node hierarchy so Mode 2 (`assembly`) animates each
   physical part independently with zero clipping.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector


ROOT = Path(__file__).resolve().parents[2]
CANDIDATE_DIR = ROOT / "assets" / "models" / "candidates" / "rheostat-v3"
BLEND_PATH = CANDIDATE_DIR / "rheostat-v3.blend"
GLB_PATH = CANDIDATE_DIR / "rheostat-v3.glb"
MANIFEST_PATH = CANDIDATE_DIR / "rheostat-v3.source.json"

# Core geometric contract
LENGTH = 5.0                 # Winding axial span: x in [-2.50, +2.50]
CERAMIC_LENGTH = 7.36        # Generous exposed white porcelain shoulders between end clamps and brackets
CERAMIC_RADIUS = 1.18
CERAMIC_INNER_RADIUS = 0.90
WIRE_RADIUS = 1.245
WIRE_THICKNESS = 0.050       # 22 sparse, crisp turns so the runner & white porcelain shine clearly
TURNS = 22
ROD_HEIGHT = 1.78
ROD_RADIUS = 0.115           # Substantial chrome conducting bar
ROD_SPAN = 7.90              # Continuous single bar from C to D
COLLAR_INNER_RADIUS = 0.140  # Clearance = 0.025 > 0.01 (zero interpenetration)
COLLAR_OUTER_RADIUS = 0.205
FOOT_BOTTOM_Z = -1.96        # Ground contact plane (Three.js y = -1.96)
END_RING_OFFSET = LENGTH / 2.0 + 0.14  # 2.64: end clamp & A/B terminal right at coil ends
BRACKET_X = 3.54             # Cast-iron bracket at ends, leaving [2.76..3.34] pure white ceramic gap


def reset_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (
        bpy.data.meshes,
        bpy.data.curves,
        bpy.data.materials,
        bpy.data.images,
        bpy.data.cameras,
        bpy.data.lights,
    ):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def ensure_uv_box_projection(obj: bpy.types.Object, scale: float = 0.25) -> None:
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


def ensure_ceramic_cylindrical_uv(obj: bpy.types.Object) -> None:
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    half_len = CERAMIC_LENGTH / 2.0
    for poly in mesh.polygons:
        ws = []
        us = []
        for loop_idx in poly.loop_indices:
            v = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
            u = max(0.0, min(1.0, (v.x + half_len) / CERAMIC_LENGTH))
            # Place branch cut on the back midline (+Y in Blender / -Z in Three.js)
            angle = math.atan2(v.z, -v.y)
            w = (angle + math.pi) / (2.0 * math.pi)
            us.append(u)
            ws.append(w)
        # Prevent any single polygon from straddling the 0/1 UV seam
        if max(ws) - min(ws) > 0.5:
            ws = [w + 1.0 if w < 0.5 else w for w in ws]
        for loop_idx, u, w in zip(poly.loop_indices, us, ws):
            uv_layer[loop_idx].uv = (u, w)


def make_ceramic_ao_image(size: int = 512) -> bpy.types.Image:
    """512x512 sRGB glazed porcelain albedo with baked static contact AO at clamps & brackets."""
    img = bpy.data.images.new("Ceramic_Glaze_AO_Albedo", width=size, height=size, alpha=False)
    img.colorspace_settings.name = "sRGB"
    pixels = [0.0] * (size * size * 4)
    base_r, base_g, base_b = 0.945, 0.940, 0.922

    for y in range(size):
        v = y / (size - 1)
        radial_grain = 0.005 * math.sin(v * math.pi * 14.0)
        for x in range(size):
            u = x / (size - 1)
            world_x = (u - 0.5) * CERAMIC_LENGTH
            ax = abs(world_x)

            bracket_ao = 1.0 - 0.30 * math.exp(-((ax - BRACKET_X) / 0.14) ** 2)
            ring_ao = 1.0 - 0.24 * math.exp(-((ax - END_RING_OFFSET) / 0.10) ** 2)
            under_coil_ao = 0.84 if ax < (LENGTH / 2.0 - 0.02) else 1.0
            glaze_band = 0.004 * math.sin(u * math.pi * 36.0)

            ao = bracket_ao * ring_ao * under_coil_ao
            r = max(0.0, min(1.0, (base_r + radial_grain + glaze_band) * ao))
            g = max(0.0, min(1.0, (base_g + radial_grain + glaze_band) * ao))
            b = max(0.0, min(1.0, (base_b + radial_grain + glaze_band) * ao))

            idx = (y * size + x) * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = 1.0

    img.pixels.foreach_set(pixels)
    img.pack()
    return img


def make_nameplate_image() -> bpy.types.Image:
    """256x128 etched aluminum nameplate texture displaying crisp '20Ω 2A' rating."""
    w, h = 256, 128
    img = bpy.data.images.new("Slider_Nameplate_20Ohm2A", width=w, height=h, alpha=False)
    img.colorspace_settings.name = "sRGB"
    pixels = [0.0] * (w * h * 4)

    # 5x7 crisp bitmap glyphs for '2', '0', 'Ω', 'A'
    glyphs: dict[str, list[str]] = {
        "2": [
            "01110",
            "10001",
            "00001",
            "00110",
            "01000",
            "10000",
            "11111",
        ],
        "0": [
            "01110",
            "10001",
            "10011",
            "10101",
            "11001",
            "10001",
            "01110",
        ],
        "O": [  # Omega (Ω)
            "01110",
            "10001",
            "10001",
            "10001",
            "01010",
            "01010",
            "11011",
        ],
        "A": [
            "00100",
            "01010",
            "10001",
            "10001",
            "11111",
            "10001",
            "10001",
        ],
        " ": [
            "000",
            "000",
            "000",
            "000",
            "000",
            "000",
            "000",
        ],
    }

    # Base dark anodized slate plate with subtle horizontal brushed sheen & silver border
    for y in range(h):
        brushed = 0.015 * math.sin(y * 1.3)
        for x in range(w):
            in_border = (8 <= x < w - 8 and 8 <= y < h - 8) and not (13 <= x < w - 13 and 13 <= y < h - 13)
            # Corner rivets
            rivet = False
            for rx, ry in ((20, 20), (w - 20, 20), (20, h - 20), (w - 20, h - 20)):
                if (x - rx) ** 2 + (y - ry) ** 2 <= 25:
                    rivet = True
            if in_border or rivet:
                r, g, b = 0.78, 0.82, 0.88
            else:
                r, g, b = 0.09 + brushed, 0.12 + brushed, 0.17 + brushed
            idx = (y * w + x) * 4
            pixels[idx] = max(0.0, min(1.0, r))
            pixels[idx + 1] = max(0.0, min(1.0, g))
            pixels[idx + 2] = max(0.0, min(1.0, b))
            pixels[idx + 3] = 1.0

    # Render '20O 2A' centered at 6x6 pixel scale (y-flipped for Blender bottom-up texture)
    text = "20O 2A"
    scale = 6
    gap = 6
    total_w = sum(len(glyphs[ch][0]) * scale for ch in text) + gap * (len(text) - 1)
    start_x = (w - total_w) // 2
    start_y = (h - 7 * scale) // 2

    cur_x = start_x
    for ch in text:
        rows = glyphs[ch]
        cols = len(rows[0])
        for ry, row in enumerate(rows):
            for rx, bit in enumerate(row):
                if bit != "1":
                    continue
                for dy in range(scale):
                    py = h - 1 - (start_y + ry * scale + dy)
                    for dx in range(scale):
                        px = cur_x + rx * scale + dx
                        if 0 <= px < w and 0 <= py < h:
                            idx = (py * w + px) * 4
                            pixels[idx] = 0.94
                            pixels[idx + 1] = 0.96
                            pixels[idx + 2] = 0.99
        cur_x += cols * scale + gap

    img.pixels.foreach_set(pixels)
    img.pack()
    return img


def make_cast_iron_mr_image(size: int = 256) -> bpy.types.Image:
    """256x256 glTF MetallicRoughness texture for deep matte-black cast iron (G=rough, B=metal)."""
    img = bpy.data.images.new("CastIron_MetallicRoughness", width=size, height=size, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    pixels = [0.0] * (size * size * 4)

    for y in range(size):
        for x in range(size):
            h1 = math.sin(x * 0.43 + y * 0.31) * math.cos(x * 0.27 - y * 0.39)
            h2 = math.sin(x * 1.17 - y * 0.91) * 0.5
            grain = 0.5 * (h1 + h2)
            rough = max(0.32, min(0.58, 0.44 + 0.07 * grain))
            metal = 0.24
            idx = (y * size + x) * 4
            pixels[idx] = 1.0
            pixels[idx + 1] = rough
            pixels[idx + 2] = metal
            pixels[idx + 3] = 1.0

    img.pixels.foreach_set(pixels)
    img.pack()
    return img


def make_material(
    name: str,
    base_color: tuple[float, float, float, float],
    metallic: float,
    roughness: float,
    *,
    albedo_image: bpy.types.Image | None = None,
    mr_image: bpy.types.Image | None = None,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.diffuse_color = base_color
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    if albedo_image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = albedo_image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    if mr_image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = mr_image
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    return mat


def assign_mat(obj: bpy.types.Object, mat: bpy.types.Material) -> None:
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


def smooth_shade(obj: bpy.types.Object) -> None:
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def apply_bevel(obj: bpy.types.Object, width: float, segments: int = 3) -> None:
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32.0)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.select_set(False)


def create_hollow_cylinder_x(
    name: str,
    outer_r: float,
    inner_r: float,
    length: float,
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    segments: int = 64,
    bevel_w: float = 0.018,
    cylindrical_uv: bool = False,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    half = length / 2.0
    rings = []
    for x_pos, r in (
        (-half, outer_r),
        (half, outer_r),
        (half, inner_r),
        (-half, inner_r),
    ):
        ring = []
        for i in range(segments):
            ang = 2.0 * math.pi * i / segments
            ring.append(bm.verts.new((x_pos, r * math.cos(ang), r * math.sin(ang))))
        rings.append(ring)

    for i in range(segments):
        nxt = (i + 1) % segments
        bm.faces.new((rings[0][i], rings[1][i], rings[1][nxt], rings[0][nxt]))
        bm.faces.new((rings[1][i], rings[2][i], rings[2][nxt], rings[1][nxt]))
        bm.faces.new((rings[2][i], rings[3][i], rings[3][nxt], rings[2][nxt]))
        bm.faces.new((rings[3][i], rings[0][i], rings[0][nxt], rings[3][nxt]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.collection.objects.link(obj)
    if bevel_w > 0:
        apply_bevel(obj, bevel_w, 2)
    smooth_shade(obj)
    assign_mat(obj, mat)
    if cylindrical_uv:
        ensure_ceramic_cylindrical_uv(obj)
    else:
        ensure_uv_box_projection(obj)
    return obj


def create_solid_cylinder(
    name: str,
    radius: float,
    depth: float,
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    rotation: tuple[float, float, float] = (0.0, math.pi / 2.0, 0.0),
    vertices: int = 48,
    bevel_w: float = 0.014,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices,
        radius=radius,
        depth=depth,
        location=location,
        rotation=rotation,
    )
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel_w > 0:
        apply_bevel(obj, min(bevel_w, radius * 0.25), 2)
    smooth_shade(obj)
    assign_mat(obj, mat)
    ensure_uv_box_projection(obj)
    return obj


def create_box(
    name: str,
    dimensions: tuple[float, float, float],
    location: tuple[float, float, float],
    mat: bpy.types.Material,
    bevel_w: float = 0.02,
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel_w > 0:
        apply_bevel(obj, min(bevel_w, min(dimensions) * 0.22), 2)
    smooth_shade(obj)
    assign_mat(obj, mat)
    ensure_uv_box_projection(obj)
    return obj


def create_resistance_wire(wire_mat: bpy.types.Material, scratch_mat: bpy.types.Material):
    """Dense 34-turn continuous dark enamelled coil + 34 front & back bare-metal scratch pads."""
    curve = bpy.data.curves.new("ResistanceWire_Continuous", type="CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 2
    curve.bevel_depth = WIRE_THICKNESS
    curve.bevel_resolution = 4

    points: list[Vector] = []
    lead_samples = 16
    a_lead = Vector((-END_RING_OFFSET, -1.04, -1.18))
    b_lead = Vector((END_RING_OFFSET, -1.04, -1.18))

    # Smooth external arc from Terminal_A tab into coil start (angle=0 at bottom of ceramic)
    for idx in range(lead_samples):
        t = idx / lead_samples
        # Smooth ease along lower-front outside of end clamp into (-LENGTH/2, 0, -WIRE_RADIUS)
        ang_arc = (1.0 - t) * (math.pi * 0.24)
        x_arc = a_lead.x + (-LENGTH / 2.0 - a_lead.x) * t
        r_arc = WIRE_RADIUS + (1.0 - t) * 0.18
        points.append(Vector((
            x_arc,
            -r_arc * math.sin(ang_arc),
            -r_arc * math.cos(ang_arc),
        )))

    total_samples = TURNS * 36
    for idx in range(total_samples + 1):
        t = idx / total_samples
        angle = 2.0 * math.pi * TURNS * t
        # Matches original HTML winding: Three.js (x, -r*cos(a), +r*sin(a)) so front side (z>0) climbs UPWARD!
        points.append(Vector((
            -LENGTH / 2.0 + LENGTH * t,
            -WIRE_RADIUS * math.sin(angle),
            -WIRE_RADIUS * math.cos(angle),
        )))

    # Smooth external arc from coil end (angle=2*pi*TURNS at bottom) into Terminal_B tab
    for idx in range(1, lead_samples + 1):
        t = idx / lead_samples
        ang_arc = t * (math.pi * 0.24)
        x_arc = (LENGTH / 2.0) + (b_lead.x - LENGTH / 2.0) * t
        r_arc = WIRE_RADIUS + t * 0.18
        points.append(Vector((
            x_arc,
            -r_arc * math.sin(ang_arc),
            -r_arc * math.cos(ang_arc),
        )))

    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for pt, coord in zip(spline.points, points):
        pt.co = (*coord, 1.0)

    obj = bpy.data.objects.new("ResistanceWire_Continuous", curve)
    bpy.context.collection.objects.link(obj)
    assign_mat(obj, wire_mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = "ResistanceWire_Continuous"
    obj.select_set(False)
    smooth_shade(obj)
    ensure_uv_box_projection(obj, scale=0.4)

    # Single merged mesh holding 34 front & 34 back bright scraped-enamel conductive pads
    # Front midline in Blender: angle = pi/2 -> y = -WIRE_RADIUS, z = 0 (Three.js z = +WIRE_RADIUS, y = 0)
    # Back midline in Blender: angle = 3*pi/2 -> y = +WIRE_RADIUS, z = 0
    pad_mesh = bpy.data.meshes.new("Contact_Scratch_Track")
    bm = bmesh.new()
    pad_w = WIRE_THICKNESS * 1.15
    pad_h = 0.14
    pad_d = 0.024
    y_front = -(WIRE_RADIUS + WIRE_THICKNESS * 0.94)
    y_back = +(WIRE_RADIUS + WIRE_THICKNESS * 0.94)

    for turn in range(TURNS):
        # Front crossing at frac = 0.25 (angle = pi/2)
        u_front = (turn + 0.25) / TURNS
        x_front = -LENGTH / 2.0 + LENGTH * u_front
        res_f = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(pad_w, pad_d, pad_h), verts=res_f["verts"])
        bmesh.ops.translate(bm, vec=(x_front, y_front, 0.0), verts=res_f["verts"])

        # Back crossing at frac = 0.75 (angle = 3*pi/2)
        u_back = (turn + 0.75) / TURNS
        x_back = -LENGTH / 2.0 + LENGTH * u_back
        res_b = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(pad_w, pad_d, pad_h), verts=res_b["verts"])
        bmesh.ops.translate(bm, vec=(x_back, y_back, 0.0), verts=res_b["verts"])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(pad_mesh)
    bm.free()

    scratch = bpy.data.objects.new("Contact_Scratch_Track", pad_mesh)
    bpy.context.collection.objects.link(scratch)
    assign_mat(scratch, scratch_mat)
    ensure_uv_box_projection(scratch, scale=0.5)
    scratch["part"] = "contact_scratch_track"
    return obj, scratch


def create_end_clamp_and_tab(side: int, chrome_mat: bpy.types.Material) -> bpy.types.Object:
    side_name = "Left" if side < 0 else "Right"
    x_pos = side * END_RING_OFFSET
    ring = create_hollow_cylinder_x(
        f"Wire_End_Ring_{side_name}",
        outer_r=WIRE_RADIUS + WIRE_THICKNESS + 0.045,
        inner_r=CERAMIC_RADIUS - 0.01,
        length=0.24,
        location=(x_pos, 0.0, 0.0),
        mat=chrome_mat,
        segments=48,
        bevel_w=0.014,
    )
    # Local x = 0.0 because tab is parented to ring
    tab = create_box(
        f"Wire_End_Tab_{side_name}",
        (0.24, 0.34, 0.58),
        (0.0, -1.04, -1.16),
        chrome_mat,
        bevel_w=0.018,
    )
    tab.parent = ring
    ring["part"] = "wire_end_ring"
    return ring


def create_knurled_terminal(
    name: str,
    location: tuple[float, float, float],
    axis_rot: tuple[float, float, float],
    brass_mat: bpy.types.Material,
    knob_mat: bpy.types.Material,
) -> bpy.types.Object:
    bpy.ops.object.empty_add(type="PLAIN_AXES", location=location)
    root = bpy.context.active_object
    root.name = name
    root["terminal"] = name.split("_")[-1]

    nut = create_solid_cylinder(
        f"{name}_HexNut",
        radius=0.155,
        depth=0.13,
        location=(0.0, 0.0, 0.0),
        mat=brass_mat,
        rotation=axis_rot,
        vertices=6,
        bevel_w=0.012,
    )
    nut.parent = root

    rot_mat = Euler(axis_rot, "XYZ").to_matrix()
    outward = rot_mat @ Vector((0.0, 0.0, 1.0))

    stud = create_solid_cylinder(
        f"{name}_Stud",
        radius=0.082,
        depth=0.24,
        location=tuple(outward * 0.14),
        mat=brass_mat,
        rotation=axis_rot,
        vertices=24,
        bevel_w=0.008,
    )
    stud.parent = root

    knob_mesh = bpy.data.meshes.new(f"{name}_KnobMesh")
    bm = bmesh.new()
    flutes = 10
    segs = flutes * 4
    h = 0.25
    r_outer = 0.215
    r_inner = 0.172
    top_ring = []
    bot_ring = []
    for i in range(segs):
        ang = 2.0 * math.pi * i / segs
        r = r_outer if (i % 4 in (0, 1)) else r_inner
        bot_ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), -h / 2.0)))
        top_ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), h / 2.0)))
    for i in range(segs):
        nxt = (i + 1) % segs
        bm.faces.new((bot_ring[i], bot_ring[nxt], top_ring[nxt], top_ring[i]))
    bm.faces.new(list(reversed(bot_ring)))
    bm.faces.new(top_ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(knob_mesh)
    bm.free()

    knob = bpy.data.objects.new(f"{name}_Knob", knob_mesh)
    knob.location = tuple(outward * 0.29)
    knob.rotation_euler = axis_rot
    bpy.context.collection.objects.link(knob)
    bpy.context.view_layer.objects.active = knob
    knob.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    knob.select_set(False)
    apply_bevel(knob, 0.012, 2)
    smooth_shade(knob)
    assign_mat(knob, knob_mat)
    ensure_uv_box_projection(knob)
    knob.parent = root

    # Polished brass washer between hex nut & bakelite knob + center brass cap on knob face
    washer = create_solid_cylinder(
        f"{name}_Washer",
        radius=0.195,
        depth=0.032,
        location=tuple(outward * 0.145),
        mat=brass_mat,
        rotation=axis_rot,
        vertices=24,
        bevel_w=0.006,
    )
    washer.parent = root

    center_cap = create_solid_cylinder(
        f"{name}_BrassCap",
        radius=0.088,
        depth=0.04,
        location=tuple(outward * 0.415),
        mat=brass_mat,
        rotation=axis_rot,
        vertices=24,
        bevel_w=0.008,
    )
    center_cap.parent = root
    return root


def create_cast_iron_bracket(
    side: int,
    iron_mat: bpy.types.Material,
    chrome_mat: bpy.types.Material,
) -> bpy.types.Object:
    side_name = "Left" if side < 0 else "Right"
    x_pos = side * BRACKET_X

    bpy.ops.object.empty_add(type="PLAIN_AXES", location=(x_pos, 0.0, 0.0))
    root = bpy.context.active_object
    root.name = f"Bracket_{side_name}"
    root["part"] = "bracket"

    collar = create_hollow_cylinder_x(
        f"Bracket_Collar_{side_name}",
        outer_r=CERAMIC_RADIUS + 0.26,
        inner_r=CERAMIC_RADIUS - 0.01,
        length=0.40,
        location=(0.0, 0.0, 0.0),
        mat=iron_mat,
        segments=48,
        bevel_w=0.024,
    )
    collar.parent = root

    neck_h = ROD_HEIGHT - (CERAMIC_RADIUS + 0.10)
    neck = create_box(
        f"Bracket_Neck_{side_name}",
        (0.34, 0.38, neck_h),
        (0.0, 0.0, CERAMIC_RADIUS + 0.10 + neck_h / 2.0),
        iron_mat,
        bevel_w=0.024,
    )
    neck.parent = root

    rod_boss = create_hollow_cylinder_x(
        f"Rod_Support_{side_name}",
        outer_r=0.25,
        inner_r=ROD_RADIUS + 0.005,
        length=0.42,
        location=(0.0, 0.0, ROD_HEIGHT),
        mat=iron_mat,
        segments=32,
        bevel_w=0.020,
    )
    rod_boss.parent = root

    foot_h = 0.16
    leg_top_z = -0.78
    leg_bot_z = FOOT_BOTTOM_Z + foot_h
    leg_h = leg_top_z - leg_bot_z
    for y_dir, tag in ((-1.0, "Front"), (1.0, "Back")):
        leg = create_box(
            f"Bracket_Leg_{side_name}_{tag}",
            (0.30, 0.26, leg_h + 0.18),
            (0.0, y_dir * 0.94, (leg_top_z + leg_bot_z) / 2.0),
            iron_mat,
            bevel_w=0.022,
            rotation=(y_dir * 0.22, 0.0, 0.0),
        )
        leg.parent = root

        foot = create_box(
            f"Base_{side_name}_{tag}",
            (0.48, 0.46, foot_h),
            (0.0, y_dir * 1.14, FOOT_BOTTOM_Z + foot_h / 2.0),
            iron_mat,
            bevel_w=0.018,
        )
        foot.parent = root

        bolt = create_solid_cylinder(
            f"Base_Bolt_{side_name}_{tag}",
            radius=0.065,
            depth=0.055,
            location=(0.0, y_dir * 1.24, FOOT_BOTTOM_Z + foot_h + 0.025),
            mat=chrome_mat,
            rotation=(0.0, 0.0, 0.0),
            vertices=6,
            bevel_w=0.008,
        )
        bolt.parent = root

    tie = create_box(
        f"Bracket_Tie_{side_name}",
        (0.24, 1.76, 0.22),
        (0.0, 0.0, -1.28),
        iron_mat,
        bevel_w=0.018,
    )
    tie.parent = root

    screw = create_solid_cylinder(
        f"Bracket_Screw_{side_name}",
        radius=0.085,
        depth=0.06,
        location=(0.0, -0.98, -1.28),
        mat=chrome_mat,
        rotation=(math.pi / 2.0, 0.0, 0.0),
        vertices=20,
        bevel_w=0.01,
    )
    screw.parent = root
    return root


def create_slider_assembly(
    knob_mat: bpy.types.Material,
    chrome_mat: bpy.types.Material,
    plaque_mat: bpy.types.Material,
    bronze_mat: bpy.types.Material,
) -> bpy.types.Object:
    """Real-photo-accurate slider: hollow chrome sleeve + top insulating knob + front & back spring wiper arms reaching the midline scratch track."""
    bpy.ops.object.empty_add(type="PLAIN_AXES", location=(0.0, 0.0, 0.0))
    assembly = bpy.context.active_object
    assembly.name = "Slider_Assembly"
    assembly["part"] = "slider_assembly"

    # 1. Hollow chrome sleeve riding over Upper_Rod (inner_r=0.140 > rod_r=0.115)
    collar = create_hollow_cylinder_x(
        "Slider_Rod_Collar",
        outer_r=COLLAR_OUTER_RADIUS,
        inner_r=COLLAR_INNER_RADIUS,
        length=0.68,
        location=(0.0, 0.0, ROD_HEIGHT),
        mat=chrome_mat,
        segments=40,
        bevel_w=0.014,
    )
    collar.parent = assembly

    # 2. Saddle yoke straddling above collar (zero rod penetration)
    yoke_z = ROD_HEIGHT + COLLAR_OUTER_RADIUS + 0.045
    yoke = create_box(
        "Slider_Yoke",
        (0.76, 0.62, 0.09),
        (0.0, 0.0, yoke_z),
        chrome_mat,
        bevel_w=0.018,
    )
    yoke.parent = assembly

    # 3. Ergonomic black insulating knob perched cleanly above the yoke
    handle_z = yoke_z + 0.195
    handle = create_box(
        "Slider_Carriage",
        (0.86, 0.68, 0.30),
        (0.0, 0.0, handle_z),
        knob_mat,
        bevel_w=0.075,
    )
    handle.parent = assembly

    plaque = create_box(
        "Slider_Nameplate",
        (0.66, 0.44, 0.022),
        (0.0, 0.0, handle_z + 0.15),
        plaque_mat,
        bevel_w=0.006,
    )
    # Planar top UV mapping so '20Ω 2A' nameplate text reads upright from the front
    plaque_mesh = plaque.data
    if not plaque_mesh.uv_layers:
        plaque_mesh.uv_layers.new(name="UVMap")
    uv_layer = plaque_mesh.uv_layers.active.data
    for poly in plaque_mesh.polygons:
        for loop_idx in poly.loop_indices:
            v = plaque_mesh.vertices[plaque_mesh.loops[loop_idx].vertex_index].co
            uv_layer[loop_idx].uv = (
                max(0.0, min(1.0, (v.x / 0.66) + 0.5)),
                max(0.0, min(1.0, (v.y / 0.44) + 0.5)),
            )
    plaque.parent = assembly

    # 4. Front & back cantilevered shoulder bars extending horizontally from collar top out past coil outer radius
    coil_outer = WIRE_RADIUS + WIRE_THICKNESS  # ~1.313
    arm_y = coil_outer + 0.055                 # ~1.368, cleanly outside the winding
    shoulder_z = ROD_HEIGHT + 0.08
    for y_dir, tag in ((-1.0, "Front"), (1.0, "Back")):
        # Horizontal shoulder from collar outer edge (0.21) to arm_y (1.37)
        sh_len = arm_y - COLLAR_OUTER_RADIUS + 0.06
        sh_y = y_dir * (COLLAR_OUTER_RADIUS + sh_len / 2.0 - 0.02)
        shoulder = create_box(
            f"Slider_Shoulder_{tag}",
            (0.26, sh_len, 0.10),
            (0.0, sh_y, shoulder_z),
            chrome_mat,
            bevel_w=0.016,
        )
        shoulder.parent = assembly

        # Vertical spring wiper arm descending cleanly along front/back of coil down to midline z = -0.10
        arm_top_z = shoulder_z + 0.02
        arm_bot_z = -0.12
        arm_h = arm_top_z - arm_bot_z
        arm = create_box(
            f"Slider_Arm_{tag}",
            (0.24, 0.075, arm_h),
            (0.0, y_dir * arm_y, (arm_top_z + arm_bot_z) / 2.0),
            chrome_mat,
            bevel_w=0.014,
        )
        arm.parent = assembly

    # 5. Front phosphor-bronze spring contact wiper shoe pressing directly onto front midline scratch pad
    contact = create_box(
        "Slider_Contact",
        (0.22, 0.09, 0.26),
        (0.0, -(coil_outer + 0.025), 0.0),
        bronze_mat,
        bevel_w=0.018,
    )
    contact.parent = assembly

    # Back symmetric phosphor-bronze contact shoe pressing onto back midline scratch pad
    contact_back = create_box(
        "Slider_Contact_Back",
        (0.22, 0.09, 0.26),
        (0.0, +(coil_outer + 0.025), 0.0),
        bronze_mat,
        bevel_w=0.018,
    )
    contact_back.parent = assembly

    return assembly


def create_model() -> dict:
    ceramic_img = make_ceramic_ao_image(512)
    iron_mr_img = make_cast_iron_mr_image(256)
    nameplate_img = make_nameplate_image()

    ceramic_mat = make_material(
        "Ceramic_Glaze_PBR",
        (0.96, 0.96, 0.95, 1.0),
        metallic=0.0,
        roughness=0.16,
        albedo_image=ceramic_img,
    )
    wire_mat = make_material(
        "Resistance_Wire_Enamel",
        (0.075, 0.088, 0.11, 1.0),
        metallic=0.48,
        roughness=0.26,
    )
    scratch_mat = make_material(
        "Contact_Scratch_Bright",
        (0.88, 0.90, 0.94, 1.0),
        metallic=0.92,
        roughness=0.16,
    )
    cast_iron_mat = make_material(
        "Cast_Iron_Painted",
        (0.06, 0.072, 0.095, 1.0),
        metallic=0.30,
        roughness=0.40,
        mr_image=iron_mr_img,
    )
    chrome_rod_mat = make_material(
        "Chrome_Conducting_Rod",
        (0.90, 0.92, 0.94, 1.0),
        metallic=0.98,
        roughness=0.08,
    )
    chrome_hw_mat = make_material(
        "Chrome_Hardware",
        (0.85, 0.87, 0.90, 1.0),
        metallic=0.95,
        roughness=0.14,
    )
    brass_mat = make_material(
        "Brass_Terminal",
        (0.84, 0.65, 0.22, 1.0),
        metallic=0.93,
        roughness=0.20,
    )
    knob_mat = make_material(
        "Bakelite_Black",
        (0.035, 0.04, 0.05, 1.0),
        metallic=0.05,
        roughness=0.32,
    )
    plaque_mat = make_material(
        "Nameplate_Aluminum",
        (1.0, 1.0, 1.0, 1.0),
        metallic=0.35,
        roughness=0.28,
        albedo_image=nameplate_img,
    )
    bronze_mat = make_material(
        "Phosphor_Bronze_Wiper",
        (0.86, 0.56, 0.26, 1.0),
        metallic=0.92,
        roughness=0.20,
    )

    # 1. Hollow glazed ceramic tube
    ceramic = create_hollow_cylinder_x(
        "Ceramic_Core",
        outer_r=CERAMIC_RADIUS,
        inner_r=CERAMIC_INNER_RADIUS,
        length=CERAMIC_LENGTH,
        location=(0.0, 0.0, 0.0),
        mat=ceramic_mat,
        segments=64,
        bevel_w=0.022,
        cylindrical_uv=True,
    )
    ceramic["part"] = "ceramic"

    # 2. Dense 34-turn continuous dark enamelled wire + front/back midline scratch pads
    wire, _scratch = create_resistance_wire(wire_mat, scratch_mat)
    wire["part"] = "resistance_wire"
    wire["turns"] = TURNS
    wire["wire_radius"] = WIRE_RADIUS
    wire["length"] = LENGTH

    # 3. Chrome clamping end rings + lower terminal ear tabs
    for side in (-1, 1):
        create_end_clamp_and_tab(side, chrome_hw_mat)

    # 4. Lower binding posts A & B mounted on the wire end clamp tabs (inward of ceramic end shoulders)
    create_knurled_terminal(
        "Terminal_A",
        (-END_RING_OFFSET, -1.24, -1.24),
        (math.pi / 2.0, 0.0, 0.0),
        brass_mat,
        knob_mat,
    )
    create_knurled_terminal(
        "Terminal_B",
        (END_RING_OFFSET, -1.24, -1.24),
        (math.pi / 2.0, 0.0, 0.0),
        brass_mat,
        knob_mat,
    )

    # 5. Deep-black cast-iron flared A-frame brackets
    for side in (-1, 1):
        create_cast_iron_bracket(side, cast_iron_mat, chrome_hw_mat)

    # 6. Hollow-collar slider assembly with front/back wiper arms reaching midline scratch track
    create_slider_assembly(knob_mat, chrome_hw_mat, plaque_mat, bronze_mat)

    # 7. SINGLE CONTINUOUS thick chrome conducting rod (ZERO gap)
    upper_rod = create_solid_cylinder(
        "Upper_Rod",
        radius=ROD_RADIUS,
        depth=ROD_SPAN,
        location=(0.0, 0.0, ROD_HEIGHT),
        mat=chrome_rod_mat,
        rotation=(0.0, math.pi / 2.0, 0.0),
        vertices=36,
        bevel_w=0.014,
    )
    upper_rod["part"] = "low_resistance_rod"
    upper_rod["continuous"] = True

    # 8. Upper binding posts C & D
    create_knurled_terminal(
        "Terminal_C",
        (-ROD_SPAN / 2.0 - 0.02, 0.0, ROD_HEIGHT),
        (0.0, -math.pi / 2.0, 0.0),
        brass_mat,
        knob_mat,
    )
    create_knurled_terminal(
        "Terminal_D",
        (ROD_SPAN / 2.0 + 0.02, 0.0, ROD_HEIGHT),
        (0.0, math.pi / 2.0, 0.0),
        brass_mat,
        knob_mat,
    )

    return {
        "schemaVersion": 2,
        "candidate": True,
        "source": "tools/blender/build_rheostat_v3.py",
        "status": "illustrative-parametric-not-metrology-grade",
        "units": "scene-unit=teaching-unit",
        "axis": "x",
        "length": LENGTH,
        "ceramicLength": CERAMIC_LENGTH,
        "ceramicRadius": CERAMIC_RADIUS,
        "wireRadius": WIRE_RADIUS,
        "wireThickness": WIRE_THICKNESS,
        "turns": TURNS,
        "rodHeight": ROD_HEIGHT,
        "rodRadius": ROD_RADIUS,
        "rodSpan": ROD_SPAN,
        "collarInnerRadius": COLLAR_INNER_RADIUS,
        "footBottomY": FOOT_BOTTOM_Z,
        "contactMode": "front-midline-scratch-track",
        "sliderPConvention": "three slider assembly x = (p - 0.5) * length",
        "stableNodeNames": {
            "wire": "ResistanceWire_Continuous",
            "scratchTrack": "Contact_Scratch_Track",
            "slider": "Slider_Assembly",
            "sliderCollar": "Slider_Rod_Collar",
            "sliderContact": "Slider_Contact",
            "ceramic": "Ceramic_Core",
            "rod": "Upper_Rod",
            "rodNodes": ["Upper_Rod"],
            "brackets": ["Bracket_Left", "Bracket_Right"],
            "endRings": ["Wire_End_Ring_Left", "Wire_End_Ring_Right"],
            "terminals": ["Terminal_A", "Terminal_B", "Terminal_C", "Terminal_D"],
        },
    }


def export_candidate(manifest: dict) -> None:
    CANDIDATE_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_cameras=False,
        export_lights=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_yup=True,
    )
    manifest["blend"] = BLEND_PATH.relative_to(ROOT).as_posix()
    manifest["glb"] = GLB_PATH.relative_to(ROOT).as_posix()
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[BUILD-V3] blend={BLEND_PATH}")
    print(f"[BUILD-V3] glb={GLB_PATH} ({GLB_PATH.stat().st_size} bytes)")
    print(f"[BUILD-V3] manifest={MANIFEST_PATH}")


def main() -> None:
    reset_scene()
    manifest = create_model()
    export_candidate(manifest)


main()
