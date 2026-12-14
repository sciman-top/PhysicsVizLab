"""One-off lookdev comparison: programmatic softbox rig vs bundled CC0 HDRI worlds.

Renders the same lab-kit subset (15 material spheres + 4 apparatus) three times
from the committed preview camera, differing ONLY in lighting:

* ``baseline-softbox`` - the committed ``PVL_Studio_SoftboxRig`` + dark world
  (exactly what ``pnpm lookdev:lab-library`` produces today);
* ``hdri-studio`` / ``hdri-interior`` - the same objects lit by Blender's
  bundled CC0 studio HDRIs (``datafiles/studiolights/world/*.exr``, Poly Haven
  / Greg Zaal, CC0), with no softbox rig.

Output goes to ``_external/lookdev/hdri-compare/`` for visual audit by
ADR-063. Nothing in this script touches lessons or committed assets; adoption
of any HDRI into ``studioLookDev.ts`` is a separate pixel-changing slice.

Usage (via the portable Blender, see tools/blender/resolve-blender.mjs):
  blender.exe -b --factory-startup -P tools/blender/compare_hdri_lookdev.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import bpy
from mathutils import Vector

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from render_lab_library_preview import LIB_BLEND, link_collection, link_material  # noqa: E402

ROOT = SCRIPT_DIR.parents[1]
BLENDER_DATAFILES = Path(bpy.utils.resource_path('LOCAL')) / 'datafiles' / 'studiolights' / 'world'
OUT_DIR = ROOT / '_external' / 'lookdev' / 'hdri-compare'

SHOWCASE = [
    ("PVL_Apparatus_OpticalRail", "Show_OpticalRail", (0.0, 0.14, 0.0), 0.0),
    ("PVL_Apparatus_UniversalBase", "Show_UniversalBase", (-0.25, -0.02, 0.0), 10.0),
    ("PVL_Apparatus_ConvexLens", "Show_ConvexLens", (0.08, -0.02, 0.0), -18.0),
    ("PVL_Apparatus_KnifeSwitch", "Show_KnifeSwitch", (0.21, -0.04, 0.0), -10.0),
]


def setup_scene() -> None:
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

    cam_data = bpy.data.cameras.new("LookdevCamera")
    cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new("LookdevCamera", cam_data)
    cam_loc = Vector((0.0, -0.88, 0.50))
    cam_target = Vector((0.0, 0.04, 0.032))
    cam_obj.location = cam_loc
    cam_obj.rotation_euler = (cam_target - cam_loc).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj


def build_objects() -> list[str]:
    ids: list[str] = []
    # Discover the material sphere ids from the linked library itself.
    with bpy.data.libraries.load(str(LIB_BLEND), link=True) as (df, _dt):
        mat_names = [m for m in df.materials if m.startswith("PVL_Mat_")]
    mat_names.sort()
    radius = 0.018
    spacing = 0.046
    start_x = -0.5 * (len(mat_names) - 1) * spacing
    for idx, name in enumerate(mat_names):
        mat = link_material(name)
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=32, ring_count=20, radius=radius,
            location=(start_x + idx * spacing, 0.25, radius + 0.004),
        )
        sphere = bpy.context.active_object
        sphere.data.polygons.foreach_set("use_smooth", [True] * len(sphere.data.polygons))
        sphere.data.materials.append(mat)
        ids.append(name)
    for coll, inst, loc, rot_deg in SHOWCASE:
        link_collection(coll, inst, loc, rot_deg)
    return ids


def set_world_solid() -> None:
    world = bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.014, 0.026, 0.050, 1.0)
        bg.inputs[1].default_value = 0.55


def set_world_hdri(exr_path: Path) -> None:
    world = bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(exr_path))
    texco = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(texco.outputs["Generated"], env.inputs["Vector"])
    if bg is not None:
        nt.links.new(env.outputs["Color"], bg.inputs[0])


def render_variant(name: str, hdri: Path | None) -> None:
    if hdri is None:
        set_world_solid()
        link_collection("PVL_Studio_SoftboxRig", "StudioRig", (0.0, 0.0, 0.0))
    else:
        set_world_hdri(hdri)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bpy.context.scene.render.filepath = str(OUT_DIR / f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print(f"[hdri-compare] {name} -> {OUT_DIR / (name + '.png')}")


def main() -> None:
    if not LIB_BLEND.exists():
        raise FileNotFoundError(f"Missing {LIB_BLEND}; run 'corepack pnpm build:lab-library' first.")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_scene()
    ids = build_objects()
    print(f"[hdri-compare] {len(ids)} material spheres + {len(SHOWCASE)} apparatus on stage")

    variants = [("baseline-softbox", None)]
    for hdri_name in ("studio", "interior"):
        exr = BLENDER_DATAFILES / f"{hdri_name}.exr"
        if exr.exists():
            variants.append((f"hdri-{hdri_name}", exr))
        else:
            print(f"[hdri-compare] bundled HDRI missing, skipped: {exr}")

    # The softbox rig must only exist for the baseline render; render HDRI
    # variants in a scene without it. Order matters: baseline first.
    for name, hdri in variants:
        if hdri is not None:
            rig = bpy.context.scene.collection.objects.get("StudioRig")
            if rig is not None:
                bpy.context.scene.collection.objects.unlink(rig)
                bpy.data.objects.remove(rig, do_unlink=True)
        render_variant(name, hdri)


if __name__ == "__main__":
    main()
