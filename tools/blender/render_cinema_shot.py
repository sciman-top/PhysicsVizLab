"""
Cinema-grade offline Blender renderer driven by PhysicsVizLab deterministic
trajectory JSON (ADR-050).

Workflow (mirrors the AI-scripted Blender cinema paradigm while staying 100%
anchored to `src/domain/` physics truth):
  1. Export trajectory JSON:
       corepack pnpm cinema:trajectory
  2. Render 1080p @ 24fps PNG sequence with Blender EEVEE (fast, recommended on
     4 GB GPUs like GTX 1650 SUPER) or Cycles (hero optical/macro close-ups):
       blender -b -P tools/blender/render_cinema_shot.py -- \
         --trajectory _external/cinema/rheostat-trajectory.json \
         --engine EEVEE
  3. Encode classroom-ready H.264 MP4 (~3 Mbps, zero playback bottleneck on any
     classroom interactive display) with static author/license metadata:
       ffmpeg -y -framerate 24 -i _external/cinema/frames/frame_%04d.png \
         -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart \
         -metadata artist="广州番禺王耀强 (sciman逸居)" \
         -metadata copyright="© 广州番禺王耀强 (sciman逸居) · PhysicsVizLab · CC BY-NC-SA 4.0" \
         _external/cinema/rheostat-cinema.mp4
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from pbr_materials import create_principled_material  # noqa: E402

ATTRIBUTION = json.loads(
    (SCRIPT_DIR.parents[1] / "src" / "design" / "attribution.json").read_text(encoding="utf-8")
)


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Render a PhysicsVizLab cinema shot in Blender")
    parser.add_argument(
        "--trajectory",
        default="_external/cinema/rheostat-trajectory.json",
        help="Path to trajectory JSON exported by export-physics-trajectory.mjs",
    )
    parser.add_argument(
        "--out-dir",
        default="_external/cinema/frames",
        help="Output directory for 1080p PNG frame sequence",
    )
    parser.add_argument(
        "--engine",
        choices=("EEVEE", "CYCLES"),
        default="EEVEE",
        help="EEVEE for fast high-craft turnaround; CYCLES for hero path-traced shots",
    )
    parser.add_argument(
        "--samples",
        type=int,
        default=64,
        help="Render samples (64 with OpenImageDenoise fits comfortably in 4 GB VRAM)",
    )
    parser.add_argument(
        "--frames",
        default="",
        help="Optional comma-separated 1-based frame list for fast visual lookdev inspection (e.g. '1,97,193')",
    )
    return parser.parse_args(argv)


def setup_studio_scene(bpy, spec: dict, engine: str, samples: int, out_dir: Path) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    scene.render.resolution_x = 1920
    scene.render.resolution_y = 1080
    scene.render.resolution_percentage = 100
    scene.render.fps = int(spec["fps"])
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(out_dir / "frame_")
    # Embed non-visual author/copyright metadata inside rendered PNG chunks without burning pixels
    scene.render.use_stamp = False
    scene.render.use_stamp_note = True
    scene.render.stamp_note_text = ATTRIBUTION["licenses"]["assetCopyright"]
    scene.frame_start = 1
    scene.frame_end = int(spec["frameCount"])

    # Filmic / AgX color management for photography-grade highlight rolloff
    scene.view_settings.view_transform = "AgX" if "AgX" in [
        i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items
    ] else "Filmic"
    scene.view_settings.exposure = 0.15

    if engine == "CYCLES":
        scene.render.engine = "CYCLES"
        scene.cycles.samples = samples
        scene.cycles.use_denoising = True
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
        scene.cycles.max_bounces = 6
        scene.cycles.diffuse_bounces = 3
        scene.cycles.glossy_bounces = 3
    else:
        # Blender 4.2+ uses BLENDER_EEVEE_NEXT; fallback to BLENDER_EEVEE on 4.0/4.1
        eevee_enum = {
            i.identifier for i in scene.render.bl_rna.properties["engine"].enum_items
        }
        scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in eevee_enum else "BLENDER_EEVEE"
        if hasattr(scene, "eevee"):
            scene.eevee.taa_render_samples = max(32, samples)

    # Dark tabletop world with subtle ambient gradient
    world = bpy.data.worlds.new("PhysicsStudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.012, 0.024, 0.046, 1.0)
        bg.inputs[1].default_value = 0.38

    # Import GLB (Blender converts Y-up glTF into Blender Z-up on import)
    glb_path = Path(spec["model"]["glb"]).resolve()
    bpy.ops.import_scene.gltf(filepath=str(glb_path))

    # Matte-satin laboratory bench plane right under feet (subtle specular reflection + soft contact shadow)
    foot_z = float(spec["model"]["footBottomY"])
    bpy.ops.mesh.primitive_plane_add(size=60.0, location=(0.0, 0.0, foot_z))
    bench = bpy.context.active_object
    bench.name = "Lab_Bench_Surface"
    bench_mat = create_principled_material(bpy, "lab-bench", blender_name="Mat_LabBench")
    bench.data.materials.append(bench_mat)

    # Product-photography softbox rig (key overhead + cool rim + warm fill + front brass accent)
    def add_softbox(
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
        scene.collection.objects.link(light_obj)
        # Aim light cleanly toward target
        dx, dy, dz = target[0] - loc[0], target[1] - loc[1], target[2] - loc[2]
        dist_xy = math.hypot(dx, dy)
        pitch = math.atan2(dist_xy, -dz)
        yaw = math.atan2(dy, dx) - math.pi / 2.0
        light_obj.rotation_euler = (pitch, 0.0, yaw)

    add_softbox("Key_Overhead_Softbox", (0.8, -4.5, 7.6), (0.0, 0.0, 0.2), 680.0, 9.5, 3.6, (1.0, 0.97, 0.92))
    add_softbox("Rim_Cool_Left", (-8.5, 4.2, 4.0), (0.0, 0.0, 0.3), 380.0, 4.5, 5.5, (0.68, 0.88, 1.0))
    add_softbox("Fill_Warm_Right", (8.2, -3.5, 2.8), (0.0, 0.0, 0.1), 240.0, 5.0, 4.5, (1.0, 0.93, 0.82))
    add_softbox("Front_Brass_Fill", (0.0, -9.5, 2.6), (0.0, 0.0, 0.2), 180.0, 7.5, 2.2, (0.92, 0.96, 1.0))

    # Look-at empty target so full rheostat + 4 brass terminals stay centered across dolly arc
    target_empty = bpy.data.objects.new("Camera_Target", None)
    target_empty.location = (0.0, 0.0, 0.18)
    scene.collection.objects.link(target_empty)

    # Cinema 50mm lens with balanced DoF (sharp across full apparatus, gentle bokeh on far bench)
    cam_data = bpy.data.cameras.new("Cinema_Camera")
    cam_data.lens = 50.0
    cam_data.dof.use_dof = True
    cam_data.dof.focus_object = target_empty
    cam_data.dof.aperture_fstop = 5.6
    cam_obj = bpy.data.objects.new("Cinema_Camera", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    track = cam_obj.constraints.new(type="TRACK_TO")
    track.target = target_empty
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"

    # Smooth product-commercial dolly arc (left-front slight elevation -> center -> right-front)
    mid_frame = max(2, int(spec["frameCount"]) // 2)
    cam_poses = [
        (1, (-2.6, -15.4, 2.65)),
        (mid_frame, (0.0, -14.8, 2.25)),
        (int(spec["frameCount"]), (2.6, -15.2, 2.55)),
    ]
    for frame_num, loc in cam_poses:
        cam_obj.location = loc
        cam_obj.keyframe_insert(data_path="location", frame=frame_num)

    # Bind exact deterministic slider trajectory from src/domain/rheostat.ts
    slider_name = spec["model"]["sliderNodeName"]
    slider_obj = bpy.data.objects.get(slider_name)
    if slider_obj is None:
        raise RuntimeError(f"Expected slider node '{slider_name}' not found in {glb_path}")

    for item in spec["frames"]:
        frame_num = int(item["frame"])
        slider_obj.location.x = float(item["sliderX"])
        slider_obj.keyframe_insert(data_path="location", index=0, frame=frame_num)


def main() -> None:
    args = parse_args()
    traj_path = Path(args.trajectory).resolve()
    spec = json.loads(traj_path.read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        import bpy  # type: ignore
    except ImportError:
        print(
            "[render_cinema_shot] This script must be run inside Blender:\n"
            f"  blender -b -P {os.path.relpath(__file__)} -- --trajectory {args.trajectory} --engine {args.engine}"
        )
        sys.exit(2)

    setup_studio_scene(bpy, spec, args.engine, args.samples, out_dir)

    if args.frames.strip():
        frame_list = [int(x.strip()) for x in args.frames.split(",") if x.strip()]
        for frame_num in frame_list:
            bpy.context.scene.frame_set(frame_num)
            bpy.context.scene.render.filepath = str(out_dir / f"frame_{frame_num:04d}.png")
            bpy.ops.render.render(write_still=True)
        print(f"[render_cinema_shot] Rendered preview frames {frame_list} -> {out_dir}")
    else:
        bpy.ops.render.render(animation=True)
        print(f"[render_cinema_shot] Rendered {spec['frameCount']} frames -> {out_dir}")


if __name__ == "__main__":
    main()
