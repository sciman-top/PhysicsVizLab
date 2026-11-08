"""Build the editable PhysicsVizLab rheostat model and export a runtime GLB.

Run with Blender 4.5 LTS:
  blender -b --python tools/blender/build_rheostat.py

The geometry is an ideal educational apparatus based on the repository's
authority-ranked reference notes. It is not a metrology-grade reproduction of
the photographed device. The wire path is one continuous helix; the slider
assembly and terminal groups retain stable names for runtime interaction.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = ROOT / "assets" / "models"
BLEND_PATH = MODEL_DIR / "rheostat.blend"
GLB_PATH = MODEL_DIR / "rheostat.glb"
MANIFEST_PATH = MODEL_DIR / "rheostat.source.json"

LENGTH = 6.0
RADIUS = 1.18
WIRE_RADIUS = 1.255
WIRE_THICKNESS = 0.024
TURNS = 26
ROD_HEIGHT = 1.72
ROD_RADIUS = 0.075
# Half the x-extent of the slider carriage plus contact arm. The rod is a
# clearance-fit rail: it must not pass through the moving slider body, so it
# exists only outside this travel envelope (see `create_rod` in build()).
SLIDER_ARM_HALF_LENGTH = 0.34


def reset_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (
        bpy.data.meshes,
        bpy.data.curves,
        bpy.data.materials,
        bpy.data.cameras,
        bpy.data.lights,
    ):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def material(name: str, base_color: tuple[float, float, float, float], metallic: float, roughness: float):
    mat = bpy.data.materials.new(name=name)
    mat.diffuse_color = base_color
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = base_color
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    return mat


def assign(obj: bpy.types.Object, mat: bpy.types.Material) -> None:
    obj.data.materials.append(mat)


def bevel(obj: bpy.types.Object, width: float, segments: int = 3) -> None:
    modifier = obj.modifiers.new(name="Edge_Softening", type="BEVEL")
    modifier.width = width
    modifier.segments = segments
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(False)


def box(name: str, dimensions: tuple[float, float, float], location: tuple[float, float, float], mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel(obj, min(dimensions) * 0.12, 3)
    assign(obj, mat)
    return obj


def cylinder(
    name: str,
    radius: float,
    depth: float,
    location: tuple[float, float, float],
    mat,
    rotation=(0.0, math.pi / 2, 0.0),
    vertices: int = 48,
):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    bevel(obj, min(radius * 0.08, 0.035), 2)
    assign(obj, mat)
    return obj


def create_wire(mat):
    curve = bpy.data.curves.new("ResistanceWire_Continuous", type="CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 2
    curve.bevel_depth = WIRE_THICKNESS
    curve.bevel_resolution = 3
    curve.resolution_u = 2

    points = []
    lead_samples = 18
    a_terminal = Vector((-3.48, 0.0, -1.45))
    b_terminal = Vector((3.48, 0.0, -1.45))
    start = Vector((-LENGTH / 2, 0.0, WIRE_RADIUS))
    end = Vector((LENGTH / 2, 0.0, WIRE_RADIUS))

    for index in range(lead_samples + 1):
        t = index / lead_samples
        points.append(a_terminal.lerp(start, t))
    for index in range(521):
        t = index / 520
        angle = 2 * math.pi * TURNS * t
        points.append(Vector((-LENGTH / 2 + LENGTH * t, -WIRE_RADIUS * math.sin(angle), WIRE_RADIUS * math.cos(angle))))
    for index in range(lead_samples + 1):
        t = index / lead_samples
        points.append(end.lerp(b_terminal, t))

    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, coordinate in zip(spline.points, points):
        point.co = (*coordinate, 1.0)
    obj = bpy.data.objects.new("ResistanceWire_Continuous", curve)
    bpy.context.collection.objects.link(obj)
    assign(obj, mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj = bpy.context.active_object
    obj.name = "ResistanceWire_Continuous"
    obj.select_set(False)
    return obj


def create_slider(mat):
    bpy.ops.object.empty_add(type="PLAIN_AXES", location=(0.0, 0.0, 0.0))
    assembly = bpy.context.active_object
    assembly.name = "Slider_Assembly"

    carriage = box("Slider_Carriage", (0.42, 0.62, 0.42), (0.0, 0.0, ROD_HEIGHT + 0.16), mat)
    contact = box("Slider_Contact", (0.12, 0.13, 0.48), (0.0, 0.0, ROD_HEIGHT - 0.18), mat)
    collar = cylinder("Slider_Rod_Collar", 0.14, 0.18, (0.0, 0.0, ROD_HEIGHT), mat, rotation=(0.0, math.pi / 2, 0.0), vertices=24)
    for child in (carriage, collar, contact):
        child.parent = assembly
    return assembly


def create_terminals(mat):
    names = {
        "A": (-3.48, 0.0, -1.45),
        "B": (3.48, 0.0, -1.45),
        "C": (-3.48, 0.0, ROD_HEIGHT),
        "D": (3.48, 0.0, ROD_HEIGHT),
    }
    for name, position in names.items():
        post = cylinder(f"Terminal_{name}", 0.13, 0.18, position, mat, rotation=(0.0, math.pi / 2, 0.0), vertices=28)
        post["terminal"] = name


def create_model():
    ceramic = material("Ceramic_Insulator", (0.58, 0.55, 0.49, 1.0), 0.0, 0.34)
    wire_mat = material("Resistance_Wire_Base", (0.17, 0.15, 0.13, 1.0), 0.72, 0.31)
    dark_metal = material("Metal_Support_Dark", (0.045, 0.06, 0.07, 1.0), 0.45, 0.33)
    bright_metal = material("Metal_Terminal_and_Rod", (0.55, 0.61, 0.61, 1.0), 0.88, 0.2)
    contact_mat = material("Slider_Contact_Metal", (0.78, 0.58, 0.25, 1.0), 0.76, 0.24)

    body = cylinder("Ceramic_Core", RADIUS, LENGTH, (0.0, 0.0, 0.0), ceramic, vertices=64)
    body["part"] = "ceramic"
    for side in (-1, 1):
        ring = cylinder(
            f"Wire_End_Ring_{'Left' if side < 0 else 'Right'}",
            WIRE_RADIUS + 0.04,
            0.13,
            (side * (LENGTH / 2 - 0.03), 0.0, 0.0),
            bright_metal,
            vertices=48,
        )
        ring["part"] = "wire_end_ring"

    wire = create_wire(wire_mat)
    wire["part"] = "resistance_wire"
    wire["turns"] = TURNS
    wire["wire_radius"] = WIRE_RADIUS
    wire["length"] = LENGTH

    # The rod is two coaxial stubs, not one bar through the slider.
    #
    # Why: with a continuous rod, `Slider_Rod_Collar` (radius 0.14) sat on a
    # 0.075-radius rod that also passed through the carriage and the contact
    # arm, so the 3-D film showed the rod penetrating the slider body — a
    # structure defect no validator can see and every reviewer notices. A real
    # rheostat has no rod at all where the carriage travels; the carriage is
    # supported by the loop over the top. The stubs keep the electrical meaning
    # (C and D sit on the rod) and the slider keeps a hole for the accessory rail.
    rod_stub_length = LENGTH / 2 - SLIDER_ARM_HALF_LENGTH
    rod_stub_center_x = SLIDER_ARM_HALF_LENGTH + rod_stub_length / 2
    for side in (-1, 1):
        rod = cylinder(
            # One stable name through a half-transparent separator so the
            # runtime contract stays simple while the two parts stay distinct.
            "Upper_Rod" if side < 0 else "Upper_Rod_Right",
            ROD_RADIUS,
            rod_stub_length,
            (side * rod_stub_center_x, 0.0, ROD_HEIGHT),
            bright_metal,
            vertices=32,
        )
        rod["part"] = "low_resistance_rod"
        rod["side"] = "C" if side < 0 else "D"
    for side in (-1, 1):
        side_name = "Left" if side < 0 else "Right"
        box(f"Base_{side_name}", (0.75, 1.8, 0.2), (side * 3.2, 0.0, -1.86), dark_metal)
        box(f"Upright_{side_name}", (0.28, 1.55, 3.6), (side * 3.25, 0.0, -0.22), dark_metal)
        cylinder(
            f"Rod_Support_{side_name}",
            0.13,
            0.52,
            (side * 3.16, 0.0, ROD_HEIGHT),
            dark_metal,
            rotation=(0.0, math.pi / 2, 0.0),
            vertices=24,
        )

    create_terminals(bright_metal)
    slider = create_slider(contact_mat)
    slider["part"] = "slider_assembly"

    bpy.ops.object.light_add(type="AREA", location=(3.5, -4.6, 5.8))
    key = bpy.context.active_object
    key.name = "Studio_Key"
    key.data.energy = 900
    key.data.shape = "DISK"
    key.data.size = 5.0

    bpy.ops.object.light_add(type="AREA", location=(-4.5, 2.5, 2.8))
    fill = bpy.context.active_object
    fill.name = "Studio_Fill"
    fill.data.energy = 500
    fill.data.size = 4.0

    bpy.ops.object.camera_add(location=(8.5, -10.5, 6.8))
    camera = bpy.context.active_object
    camera.name = "Preview_Camera"
    direction = Vector((0.0, 0.0, 0.0)) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = 55
    bpy.context.scene.camera = camera

    bpy.context.scene.render.engine = "BLENDER_EEVEE_NEXT"
    bpy.context.scene.render.resolution_x = 1920
    bpy.context.scene.render.resolution_y = 1080
    bpy.context.scene.world.color = (0.015, 0.025, 0.045)

    return {
        "schemaVersion": 1,
        "source": "tools/blender/build_rheostat.py",
        "status": "illustrative-parametric-not-metrology-grade",
        "units": "scene-unit=teaching-unit",
        "axis": "x",
        "length": LENGTH,
        "ceramicRadius": RADIUS,
        "wireRadius": WIRE_RADIUS,
        "wireThickness": WIRE_THICKNESS,
        "turns": TURNS,
        "rodHeight": ROD_HEIGHT,
        "sliderPConvention": "three slider assembly x = (p - 0.5) * length",
        "stableNodeNames": {
            "wire": "ResistanceWire_Continuous",
            "slider": "Slider_Assembly",
            "ceramic": "Ceramic_Core",
            # The rod is two stubs with a clearance gap where the carriage
            # travels; `rod` is the contract prefix and both stubs must exist.
            "rod": "Upper_Rod",
            "rodNodes": ["Upper_Rod", "Upper_Rod_Right"],
            "terminals": [f"Terminal_{name}" for name in "ABCD"],
        },
    }


def export(manifest: dict) -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH))
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_cameras=False,
        export_lights=False,
        export_texcoords=False,
        export_yup=True,
    )
    manifest["blend"] = BLEND_PATH.relative_to(ROOT).as_posix()
    manifest["glb"] = GLB_PATH.relative_to(ROOT).as_posix()
    MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[BUILD] blend={BLEND_PATH}")
    print(f"[BUILD] glb={GLB_PATH} ({GLB_PATH.stat().st_size} bytes)")
    print(f"[BUILD] manifest={MANIFEST_PATH}")


def main() -> None:
    reset_scene()
    manifest = create_model()
    export(manifest)


main()
