# PhysicsVizLab T02 环境预检（Blender 无头模式）
# 用法: blender -b --python tools/blender/precheck.py -- <output.glb>
# 闭环: 版本报告 → glTF 导出插件可用性 → 参数化螺旋网格 → 导出 GLB → 最小 GLB 校验
# 退出码: 0 = 预检通过；1 = 预检失败（原因见输出）
import json
import math
import struct
import sys

import bpy

FAILURES = []


def check(name, fn):
    try:
        value = fn()
        print(f"[PRECHECK][PASS] {name}: {value}")
        return value
    except Exception as exc:  # noqa: BLE001 - 预检脚本需要把任何失败归因清楚
        FAILURES.append(f"{name}: {exc}")
        print(f"[PRECHECK][FAIL] {name}: {exc}")
        return None


def blender_version():
    return bpy.app.version_string


def gltf_addon_ready():
    try:
        bpy.ops.preferences.addon_enable(module="io_scene_gltf2")
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"无法启用 io_scene_gltf2: {exc}") from exc
    if "io_scene_gltf2" not in sys.modules and "bl_ext.blender_org.io_scene_gltf2" not in sys.modules:
        raise RuntimeError("io_scene_gltf2 未加载")
    return "io_scene_gltf2 loaded"


def build_helix():
    """按 docs/02 参数化方程建连续螺旋（x=Lt, y=r·cos(2πNt), z=r·sin(2πNt)）。"""
    turns, radius, length, seg = 12, 0.04, 0.2, 240
    verts, edges = [], []
    for i in range(seg + 1):
        t = i / seg
        angle = 2 * math.pi * turns * t
        verts.append((-length / 2 + length * t, radius * math.cos(angle), radius * math.sin(angle)))
        if i > 0:
            edges.append((i - 1, i))
    helix_mesh = bpy.data.meshes.new("PRECHECK_helix")
    helix_mesh.from_pydata(verts, edges, [])
    helix_obj = bpy.data.objects.new("PRECHECK_helix", helix_mesh)
    bpy.context.collection.objects.link(helix_obj)
    # 面网格哨兵：保证导出器有可输出的 mesh primitive
    bpy.ops.mesh.primitive_cube_add(size=0.02, location=(0, 0.1, 0))
    cube = bpy.context.active_object
    cube.name = "PRECHECK_cube"
    for obj in (helix_obj, cube):
        obj.select_set(True)
    return f"{len(verts)} helix verts + face-mesh sentinel"


def export_glb(out_path):
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", use_selection=True)
    return out_path


def validate_glb(out_path):
    with open(out_path, "rb") as fh:
        data = fh.read()
    if len(data) < 20:
        raise RuntimeError(f"GLB 过小: {len(data)} bytes")
    magic, version, _total = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67:  # 'glTF'
        raise RuntimeError(f"GLB magic 错误: {magic:#x}")
    if version != 2:
        raise RuntimeError(f"GLB version 不是 2: {version}")
    chunk_len, chunk_type = struct.unpack_from("<II", data, 12)
    if chunk_type != 0x4E4F534A:  # 'JSON'
        raise RuntimeError(f"首 chunk 不是 JSON: {chunk_type:#x}")
    gltf = json.loads(data[20:20 + chunk_len].decode("utf-8"))
    if "asset" not in gltf or "meshes" not in gltf:
        raise RuntimeError(f"GLB JSON 缺 asset/meshes: {list(gltf)[:6]}")
    return f"{len(data)} bytes, {len(gltf['meshes'])} mesh(es), generator={gltf['asset'].get('generator', '?')}"


def main():
    argv = sys.argv
    out_path = argv[argv.index("--") + 1] if "--" in argv else "precheck-output.glb"
    print(f"[PRECHECK] blender={blender_version()} output={out_path}")
    check("blender_version", blender_version)
    check("gltf_addon", gltf_addon_ready)
    check("build_helix", build_helix)
    check("export_glb", lambda: export_glb(out_path))
    check("validate_glb", lambda: validate_glb(out_path))
    if FAILURES:
        print(f"[PRECHECK][RESULT] FAILED ({len(FAILURES)} 项)")
        for item in FAILURES:
            print(f"  - {item}")
        sys.exit(1)
    print("[PRECHECK][RESULT] OK — Blender 管线可用于 T02")


main()
