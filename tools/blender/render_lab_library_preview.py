"""Render a 1920x1080 EEVEE studio lookdev contact sheet of `assets/library/lab_kit.blend`.

Lays out all 13 physical PBR material spheres (top row) and all 7 reusable metric
laboratory apparatus collections (middle & front rows) on the standard softbox
lab bench, outputting `_external/lookdev/lab-kit-preview.png` for visual audit.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import load_physical_materials_registry  # noqa: E402

ROOT = SCRIPT_DIR.parents[1]
LIB_BLEND = ROOT / "assets" / "library" / "lab_kit.blend"
OUT_PNG = ROOT / "_external" / "lookdev" / "lab-kit-preview.png"


def link_collection(collection_name: str, instance_name: str, location=(0.0, 0.0, 0.0), rot_z: float = 0.0):
    col = bpy.data.collections.get(collection_name)
    if col is None:
        with bpy.data.libraries.load(str(LIB_BLEND), link=True) as (df, dt):
            if collection_name not in df.collections:
                raise KeyError(f"Collection {collection_name!r} missing from {LIB_BLEND}")
            dt.collections = [collection_name]
        col = dt.collections[0]
    inst = bpy.data.objects.new(instance_name, None)
    inst.instance_type = "COLLECTION"
    inst.instance_collection = col
    inst.location = location
    inst.rotation_euler = (0.0, 0.0, rot_z)
    bpy.context.scene.collection.objects.link(inst)
    return inst


def link_material(blender_name: str):
    mat = bpy.data.materials.get(blender_name)
    if mat is not None:
        return mat
    with bpy.data.libraries.load(str(LIB_BLEND), link=True) as (df, dt):
        if blender_name not in df.materials:
            raise KeyError(f"Material {blender_name!r} missing from {LIB_BLEND}")
        dt.materials = [blender_name]
    return dt.materials[0]


def main() -> None:
    if not LIB_BLEND.exists():
        raise FileNotFoundError(f"Missing {LIB_BLEND}; run 'corepack pnpm build:lab-library' first.")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    eevee_enum = {i.identifier for i in scene.render.bl_rna.properties["engine"].enum_items}
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in eevee_enum else "BLENDER_EEVEE"
    if hasattr(scene, "eevee"):
        scene.eevee.taa_render_samples = 48
        if hasattr(scene.eevee, "use_raytracing"):
            scene.eevee.use_raytracing = True

    if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items]:
        scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.25

    world = bpy.data.worlds.new("LookdevWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.014, 0.026, 0.050, 1.0)
        bg.inputs[1].default_value = 0.55

    # Link studio bench + 3-point softbox lighting rig
    link_collection("PVL_Studio_SoftboxRig", "StudioRig", (0.0, 0.0, 0.0))

    # Front & mid-ground showcase of all 7 apparatus + 3 parametric Geometry Nodes rigs (z = 0)
    link_collection("PVL_Apparatus_OpticalRail", "Show_OpticalRail", (0.0, 0.14, 0.0), 0.0)
    link_collection("PVL_Apparatus_UniversalBase", "Show_UniversalBase", (-0.25, -0.02, 0.0), math.radians(10))
    link_collection("PVL_Apparatus_MeterBody", "Show_MeterBody", (-0.08, -0.03, 0.0), math.radians(6))
    link_collection("PVL_Apparatus_ConvexLens", "Show_ConvexLens", (0.08, -0.02, 0.0), math.radians(-18))
    link_collection("PVL_Apparatus_KnifeSwitch", "Show_KnifeSwitch", (0.21, -0.04, 0.0), math.radians(-10))
    link_collection("PVL_Apparatus_BatteryHolder", "Show_BatteryHolder", (-0.20, -0.15, 0.0), math.radians(8))
    link_collection("PVL_Apparatus_BindingPost", "Show_BindingPost", (-0.04, -0.15, 0.0), 0.0)
    link_collection("PVL_Rig_CatenaryLead", "Show_CatenaryLead", (0.12, -0.16, 0.0), math.radians(8))
    link_collection("PVL_Rig_HelicalSpring", "Show_HelicalSpring", (0.31, 0.02, 0.0), 0.0)
    link_collection("PVL_Rig_VectorArrow", "Show_VectorArrow", (-0.33, 0.06, 0.0), 0.0)

    # Elevated rear showcase of all 15 physical PBR material spheres
    registry = load_physical_materials_registry()
    mat_ids = list(registry["materials"].keys())
    radius = 0.018
    spacing = 0.046
    start_x = -0.5 * (len(mat_ids) - 1) * spacing
    for idx, mat_id in enumerate(mat_ids):
        mat = link_material(f"PVL_Mat_{mat_id}")
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=32,
            ring_count=20,
            radius=radius,
            location=(start_x + idx * spacing, 0.25, radius + 0.004),
        )
        sphere = bpy.context.active_object
        sphere.name = f"MatSphere_{mat_id}"
        sphere.data.polygons.foreach_set("use_smooth", [True] * len(sphere.data.polygons))
        sphere.data.materials.append(mat)

    # Studio wide-macro camera (50 mm, full-margin 3/4 framing of all 13 spheres + 7 apparatus)
    cam_data = bpy.data.cameras.new("LookdevCamera")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("LookdevCamera", cam_data)
    cam_loc = Vector((0.0, -0.88, 0.50))
    cam_target = Vector((0.0, 0.04, 0.032))
    cam_obj.location = cam_loc
    cam_obj.rotation_euler = (cam_target - cam_loc).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    OUT_PNG.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(OUT_PNG)
    bpy.ops.render.render(write_still=True)
    print(f"[lookdev:lab-library] Rendered {OUT_PNG.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
