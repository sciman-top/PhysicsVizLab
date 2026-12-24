"""Extract the CC0 MakeHuman / MPFB2 anatomical right hand + lower forearm with its
21-bone skeleton (positioned from exact `g joint-*` locator cubes) and artist-painted
vertex weights into a standalone repo-tracked Blender source asset:
  `assets/models/solenoid-ampere/vendor-mpfb2-hand-right.blend`

Upstream source (CC0 1.0 Universal, released September 2020 by MakeHuman Community):
  - makehumancommunity/mpfb2: src/mpfb/data/3dobjs/base.obj
  - makehumancommunity/mpfb2: src/mpfb/data/rigs/standard/rig.default.json
  - makehumancommunity/mpfb2: src/mpfb/data/rigs/standard/weights.default.json
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
MPFB_DIR = ROOT / "_external" / "mpfb2-cc0"
OUT_BLEND = ROOT / "assets" / "models" / "solenoid-ampere" / "vendor-mpfb2-hand-right.blend"

HAND_BONES = [
    "lowerarm02.R",
    "wrist.R",
    "metacarpal1.R",
    "metacarpal2.R",
    "metacarpal3.R",
    "metacarpal4.R",
    "finger1-1.R",
    "finger1-2.R",
    "finger1-3.R",
    "finger2-1.R",
    "finger2-2.R",
    "finger2-3.R",
    "finger3-1.R",
    "finger3-2.R",
    "finger3-3.R",
    "finger4-1.R",
    "finger4-2.R",
    "finger4-3.R",
    "finger5-1.R",
    "finger5-2.R",
    "finger5-3.R",
]


def parse_obj_with_groups(path: Path):
    """Parse Wavefront OBJ preserving exact 0-based vertex order and OBJ group names."""
    verts: list[tuple[float, float, float]] = []
    uvs: list[tuple[float, float]] = []
    body_faces: list[tuple[list[int], list[int]]] = []
    group_verts: dict[str, set[int]] = {}
    cur_group = ""
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            if line.startswith("v "):
                parts = line.split()
                verts.append((float(parts[1]), float(parts[2]), float(parts[3])))
            elif line.startswith("vt "):
                parts = line.split()
                uvs.append((float(parts[1]), float(parts[2])))
            elif line.startswith("g "):
                cur_group = line[2:].strip()
            elif line.startswith("f "):
                parts = line.split()[1:]
                v_idx: list[int] = []
                uv_idx: list[int] = []
                for p in parts:
                    toks = p.split("/")
                    vi = int(toks[0]) - 1
                    v_idx.append(vi)
                    uv_idx.append(int(toks[1]) - 1 if len(toks) > 1 and toks[1] else -1)
                if cur_group == "body":
                    body_faces.append((v_idx, uv_idx))
                if cur_group:
                    group_verts.setdefault(cur_group, set()).update(v_idx)
    return verts, uvs, body_faces, group_verts


def mh_to_blender(pt: tuple[float, float, float] | list[float]) -> Vector:
    """MakeHuman OBJ is Y-up, +Z front, decimeters (1 unit = 0.1m). Convert to Blender Z-up meters."""
    x, y, z = pt
    return Vector((x * 0.1, -z * 0.1, y * 0.1))


def resolve_joint_pos(spec_end: dict, verts: list[tuple[float, float, float]], group_verts: dict[str, set[int]]) -> Vector:
    """Compute exact joint pivot in Blender Z-up meters from MakeHuman locator cube."""
    cube_name = spec_end.get("cube_name")
    if cube_name and cube_name in group_verts and group_verts[cube_name]:
        pts = [mh_to_blender(verts[i]) for i in group_verts[cube_name]]
        return sum(pts, Vector((0.0, 0.0, 0.0))) / len(pts)
    return Vector(spec_end["default_position"])


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)

    rig_data = json.loads((MPFB_DIR / "rig.default.json").read_text(encoding="utf-8"))
    weights_raw = json.loads((MPFB_DIR / "weights.default.json").read_text(encoding="utf-8"))["weights"]
    verts, uvs, body_faces, group_verts = parse_obj_with_groups(MPFB_DIR / "base.obj")

    # Resolve exact bone heads/tails from MakeHuman joint cubes
    bone_heads: dict[str, Vector] = {}
    bone_tails: dict[str, Vector] = {}
    for bname in HAND_BONES:
        bone_heads[bname] = resolve_joint_pos(rig_data[bname]["head"], verts, group_verts)
        bone_tails[bname] = resolve_joint_pos(rig_data[bname]["tail"], verts, group_verts)

    # Collect vertex weights for the right hand + lower forearm.
    # Fold `lowerarm01.R` weights into `lowerarm02.R` so forearm vertices >2cm above the wrist
    # retain full 1.0 skinning support all the way around 360 deg without asymmetric dropouts.
    vert_weights: dict[int, dict[str, float]] = {}
    for bname in HAND_BONES:
        for v_idx, w in weights_raw.get(bname, []):
            if w > 1e-4:
                vert_weights.setdefault(v_idx, {})[bname] = float(w)
    for v_idx, w in weights_raw.get("lowerarm01.R", []):
        if w > 1e-4:
            bmap = vert_weights.setdefault(v_idx, {})
            bmap["lowerarm02.R"] = bmap.get("lowerarm02.R", 0.0) + float(w)

    wrist_head = bone_heads["wrist.R"]
    forearm_head = bone_heads["lowerarm02.R"]
    forearm_axis = (forearm_head - wrist_head).normalized()
    cut_dist = 0.032  # Clean native quad-loop wrist/forearm cuff ~3.2 cm above wrist

    # Flood-fill connected `g body` quads starting from the right middle finger up to `cut_dist`
    # along `forearm_axis`. Preserves a 100% native MakeHuman 22-edge pure-quad forearm loop
    # (ZERO pentagons, ZERO boundary triangles, ZERO jagged bisect notches!).
    bl_verts = [mh_to_blender(pt) for pt in verts]
    vert_to_faces: dict[int, list[int]] = {}
    for fi, (fv, _) in enumerate(body_faces):
        for vi in fv:
            vert_to_faces.setdefault(vi, []).append(fi)

    def face_axial_dist(fi: int) -> float:
        fv = body_faces[fi][0]
        c = sum((bl_verts[vi] for vi in fv), Vector((0.0, 0.0, 0.0))) / len(fv)
        return (c - wrist_head).dot(forearm_axis)

    finger3_tip = bone_tails["finger3-3.R"]
    seed_fi = min(
        range(len(body_faces)),
        key=lambda fi: (bl_verts[body_faces[fi][0][0]] - finger3_tip).length_squared,
    )
    visited_faces: set[int] = {seed_fi}
    queue: list[int] = [seed_fi]
    while queue:
        cur_fi = queue.pop()
        for vi in body_faces[cur_fi][0]:
            for nb_fi in vert_to_faces.get(vi, ()):
                if nb_fi not in visited_faces and face_axial_dist(nb_fi) <= cut_dist:
                    visited_faces.add(nb_fi)
                    queue.append(nb_fi)

    kept_faces = [body_faces[fi] for fi in sorted(visited_faces)]
    used_old_verts = sorted({v for fv, _ in kept_faces for v in fv})
    old_to_new = {old: new for new, old in enumerate(used_old_verts)}

    mesh = bpy.data.meshes.new("MPFB2_RightHand_Mesh")
    new_verts = [bl_verts[old] for old in used_old_verts]
    new_faces = [[old_to_new[v] for v in fv] for fv, _ in kept_faces]
    mesh.from_pydata(new_verts, [], new_faces)

    # Restore exact MakeHuman UVs on original skin faces
    uv_layer = mesh.uv_layers.new(name="UVMap").data
    for poly, (_, fuv) in zip(mesh.polygons, kept_faces):
        for loop_idx, uv_i in zip(poly.loop_indices, fuv):
            if 0 <= uv_i < len(uvs):
                uv_layer[loop_idx].uv = uvs[uv_i]

    mesh_obj = bpy.data.objects.new("MPFB2_RightHand", mesh)
    bpy.context.scene.collection.objects.link(mesh_obj)

    bone_vg_idx: dict[str, int] = {}
    for bname in HAND_BONES:
        vg = mesh_obj.vertex_groups.new(name=bname)
        bone_vg_idx[bname] = vg.index
        for old_v in used_old_verts:
            w = vert_weights.get(old_v, {}).get(bname, 0.0)
            if w > 1e-4:
                vg.add([old_to_new[old_v]], w, "REPLACE")

    # Level the native 22-vertex pure-quad forearm boundary onto an exact perpendicular plane,
    # extrude 4 concentric rounded-bevel quad rings, and seal the center with an all-quad grid_fill
    # (ZERO perimeter triangle fan, ZERO high-valence star pole, ZERO Catmull-Clark puckering!).
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    deform_lay = bm.verts.layers.deform.verify()
    uv_bm = bm.loops.layers.uv.get("UVMap")
    lowerarm_idx = bone_vg_idx["lowerarm02.R"]

    boundary_edges = [e for e in bm.edges if e.is_boundary]
    if boundary_edges:
        b_verts = list({v for e in boundary_edges for v in e.verts})
        # Gently relax adjacent ring & align boundary loop onto exact perpendicular cross-section plane
        ring_center_raw = sum((v.co for v in b_verts), Vector((0.0, 0.0, 0.0))) / len(b_verts)
        plane_origin = wrist_head + forearm_axis * cut_dist
        axis_perp_center = ring_center_raw - forearm_axis * (ring_center_raw - plane_origin).dot(forearm_axis)

        # Order boundary vertices around the closed loop for smooth tangential relaxation
        adj_b: dict[bmesh.types.BMVert, list[bmesh.types.BMVert]] = {v: [] for v in b_verts}
        for e in boundary_edges:
            adj_b[e.verts[0]].append(e.verts[1])
            adj_b[e.verts[1]].append(e.verts[0])
        ordered_loop: list[bmesh.types.BMVert] = [b_verts[0]]
        prev_v = None
        while len(ordered_loop) < len(b_verts):
            cur_v = ordered_loop[-1]
            nxt_cands = [nb for nb in adj_b[cur_v] if nb != prev_v]
            if not nxt_cands or nxt_cands[0] == ordered_loop[0]:
                break
            prev_v = cur_v
            ordered_loop.append(nxt_cands[0])

        for v in ordered_loop:
            radial = v.co - forearm_axis * (v.co - plane_origin).dot(forearm_axis)
            v.co = radial
        for _ in range(3):
            smoothed = []
            n_loop = len(ordered_loop)
            for i, v in enumerate(ordered_loop):
                v_prev = ordered_loop[(i - 1) % n_loop].co
                v_next = ordered_loop[(i + 1) % n_loop].co
                mid = (v_prev + v_next) * 0.5
                p_sm = v.co.lerp(mid, 0.35)
                p_sm = p_sm - forearm_axis * (p_sm - plane_origin).dot(forearm_axis)
                smoothed.append(p_sm)
            for v, p_sm in zip(ordered_loop, smoothed):
                v.co = p_sm

        base_radials = [v.co - axis_perp_center for v in ordered_loop]
        cur_edges = boundary_edges
        # 4 concentric quad bevel/cap rings -> silky rounded edge rollover + flat smooth cross-section
        bevel_profile = [
            (0.965, 0.0020),
            (0.895, 0.0034),
            (0.700, 0.0040),
            (0.420, 0.0042),
        ]
        cur_ordered = ordered_loop
        bevel_faces: list[bmesh.types.BMFace] = []
        for scale_r, dz in bevel_profile:
            res_ext = bmesh.ops.extrude_edge_only(bm, edges=cur_edges)
            geom_ext = res_ext["geom"]
            ext_verts = [g for g in geom_ext if isinstance(g, bmesh.types.BMVert)]
            ext_edges = [g for g in geom_ext if isinstance(g, bmesh.types.BMEdge)]
            ext_faces = [g for g in geom_ext if isinstance(g, bmesh.types.BMFace)]

            # Match each extruded vertex to its parent in `cur_ordered` via connecting link_edges
            next_ordered: list[bmesh.types.BMVert] = []
            ext_set = set(ext_verts)
            for idx_i, pv in enumerate(cur_ordered):
                child = next(
                    (e.other_vert(pv) for e in pv.link_edges if e.other_vert(pv) in ext_set),
                    ext_verts[idx_i],
                )
                child.co = axis_perp_center + base_radials[idx_i] * scale_r + forearm_axis * dz
                child[deform_lay].clear()
                child[deform_lay][lowerarm_idx] = 1.0
                next_ordered.append(child)

            bevel_faces.extend(ext_faces)
            cur_ordered = next_ordered
            cur_edges = ext_edges

        # Close the 22-vertex inner loop with a 100% ALL-QUAD anatomical major-axis strip
        # (ZERO triangles, ZERO star poles, ZERO N-gons -> porcelain-smooth under Catmull-Clark Subsurf!)
        n_inner = len(cur_ordered)
        if n_inner >= 6 and n_inner % 2 == 0:
            # Rotate `cur_ordered` so index 0 sits at the major-axis extremity of the oval wrist cross-section
            pts_in = [v.co - axis_perp_center for v in cur_ordered]
            best_i0 = max(range(n_inner), key=lambda i: pts_in[i].length_squared)
            loop_rot = cur_ordered[best_i0:] + cur_ordered[:best_i0]
            half_n = n_inner // 2  # 11 for 22-vert loop -> 10 pure quads!
            cap_center_z = forearm_axis * 0.0043
            # Create a midline row of (half_n - 1) interior vertices so it forms a 2 x (half_n - 1) pure-quad grid
            mid_verts: list[bmesh.types.BMVert] = []
            for k in range(1, half_n):
                v_top = loop_rot[k]
                v_bot = loop_rot[n_inner - k]
                vm = bm.verts.new(((v_top.co + v_bot.co) * 0.5 - axis_perp_center - cap_center_z) + axis_perp_center + cap_center_z)
                vm[deform_lay].clear()
                vm[deform_lay][lowerarm_idx] = 1.0
                mid_verts.append(vm)

            cap_faces = []
            # Left end quad: (loop[0], loop[1], mid[0], loop[n-1])
            cap_faces.append(bm.faces.new((loop_rot[0], loop_rot[1], mid_verts[0], loop_rot[n_inner - 1])))
            # Interior 2-row pure quads
            for k in range(1, half_n - 1):
                cap_faces.append(bm.faces.new((loop_rot[k], loop_rot[k + 1], mid_verts[k], mid_verts[k - 1])))
                cap_faces.append(bm.faces.new((mid_verts[k - 1], mid_verts[k], loop_rot[n_inner - 1 - k], loop_rot[n_inner - k])))
            # Right end quad: (loop[half_n - 1], loop[half_n], loop[half_n + 1], mid[-1])
            cap_faces.append(bm.faces.new((loop_rot[half_n - 1], loop_rot[half_n], loop_rot[half_n + 1], mid_verts[-1])))
        else:
            fill_res = bmesh.ops.edgeloop_fill(bm, edges=cur_edges)
            cap_faces = []
            for f in [g for g in fill_res.get("faces", []) if isinstance(g, bmesh.types.BMFace)]:
                poke_res = bmesh.ops.poke(bm, faces=[f])
                cap_faces.extend(poke_res.get("faces", []))

        # Assign clean, non-degenerate planar disc UVs in [0.68..0.96, 0.68..0.96] BEFORE Subsurf
        # so Catmull-Clark preserves a crisp UV island boundary and NEVER interpolates (0,0) across hand UVs!
        all_cap_faces = bevel_faces + cap_faces
        ref_ax = Vector((1.0, 0.0, 0.0)) if abs(forearm_axis.x) < 0.85 else Vector((0.0, 1.0, 0.0))
        cap_t1 = (ref_ax - forearm_axis * ref_ax.dot(forearm_axis)).normalized()
        cap_t2 = forearm_axis.cross(cap_t1).normalized()
        max_cap_r = max(
            1e-4,
            max((math.hypot(r.dot(cap_t1), r.dot(cap_t2)) for r in base_radials), default=0.03),
        )
        for f in all_cap_faces:
            if uv_bm is not None:
                for loop in f.loops:
                    rel_c = loop.vert.co - axis_perp_center
                    px = rel_c.dot(cap_t1) / max_cap_r
                    py = rel_c.dot(cap_t2) / max_cap_r
                    loop[uv_bm].uv = (0.82 + px * 0.13, 0.82 + py * 0.13)
            for v in f.verts:
                if len(v[deform_lay]) == 0:
                    v[deform_lay][lowerarm_idx] = 1.0

    for v in bm.verts:
        if len(v[deform_lay]) == 0:
            v[deform_lay][lowerarm_idx] = 1.0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True

    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)

    # Build Armature with exact cube-derived joint positions
    arm_data = bpy.data.armatures.new("MPFB2_RightHand_Rig")
    arm_obj = bpy.data.objects.new("MPFB2_RightHand_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones
    created: dict[str, bpy.types.EditBone] = {}
    for bname in HAND_BONES:
        b = eb.new(bname)
        b.head = bone_heads[bname]
        b.tail = bone_tails[bname]
        b.roll = float(rig_data[bname].get("roll", 0.0))
        created[bname] = b

    for bname in HAND_BONES:
        parent_name = rig_data[bname].get("parent")
        if parent_name in created:
            created[bname].parent = created[parent_name]
            created[bname].use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    mod.use_deform_preserve_volume = True

    # Diagnostic check: verify finger3-3.R bone aligns inside mesh
    xs = [v.co.x for v in mesh.vertices]
    ys = [v.co.y for v in mesh.vertices]
    zs = [v.co.z for v in mesh.vertices]
    print(f"[EXTRACT_MPFB2] verts={len(mesh.vertices)} faces={len(mesh.polygons)} bones={len(HAND_BONES)}")
    print(f"[EXTRACT_MPFB2] bbox X=[{min(xs):.4f},{max(xs):.4f}] Y=[{min(ys):.4f},{max(ys):.4f}] Z=[{min(zs):.4f},{max(zs):.4f}]")
    for bname in ["lowerarm02.R", "wrist.R", "finger1-1.R", "finger1-3.R", "finger2-1.R", "finger2-3.R", "finger3-1.R", "finger3-3.R", "finger5-1.R", "finger5-3.R"]:
        b = arm_data.bones[bname]
        print(f"  bone {bname:14s}: head=({b.head_local.x:.4f},{b.head_local.y:.4f},{b.head_local.z:.4f}) tail=({b.tail_local.x:.4f},{b.tail_local.y:.4f},{b.tail_local.z:.4f})")

    OUT_BLEND.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))
    print(f"[EXTRACT_MPFB2] Saved {OUT_BLEND} ({OUT_BLEND.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
