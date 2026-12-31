"""
Shared Blender 4.5+ mesh lookdev polish helpers for PhysicsVizLab:
  - `attach_ao_texture_to_material`: wires a Cycles-baked AO image into Blender's
    official glTF 2.0 `glTF Material Output` Occlusion slot on `AO_UV` (`TEXCOORD_1`),
    keeping `UVMap` (`TEXCOORD_0`) untouched for albedo/micro-surface tiling.
  - `bake_static_ao_atlas`: bakes raytraced Cycles crevice & contact AO across
    stationary apparatus meshes (optionally hiding moving assemblies like rotors or
    sliders so they never stamp frozen shadows onto stationary parts).
"""

from __future__ import annotations

import math
from typing import Iterable


def attach_ao_texture_to_material(
    bpy,
    mat,
    ao_img,
    uv_layer_name: str = "AO_UV",
) -> None:
    """Wire a baked ambient occlusion map into the glTF Material Output Occlusion slot on TEXCOORD_1."""
    if not mat.use_nodes or not mat.node_tree:
        return
    nt = mat.node_tree

    # Avoid double-wiring if a material is passed twice
    if nt.nodes.get("Baked_AO_Tex") is not None:
        return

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


def bake_static_ao_atlas(
    bpy,
    target_meshes: list,
    materials_to_wire: Iterable,
    image_name: str = "PVL_Baked_AO",
    size: int = 1024,
    samples: int = 24,
    distance: float = 0.65,
    hide_during_bake: Iterable = (),
) -> object:
    """Bake Cycles raytraced crevice & contact AO across `target_meshes` into a packed linear atlas on `AO_UV`."""
    meshes = [obj for obj in target_meshes if obj is not None and obj.type == "MESH"]
    if not meshes:
        return None

    target_set = set(meshes)
    mats = list(dict.fromkeys(m for m in materials_to_wire if m is not None))
    mat_set = set(mats)

    # Isolate any unbaked / moving mesh that shares a material with `target_meshes`:
    # if an unbaked mesh lacks `AO_UV` (TEXCOORD_1), Blender's glTF exporter silently
    # remaps `occlusionTexture` to TEXCOORD_0 and projects random atlas shadows onto it.
    unbaked_copies: dict = {}
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj in target_set:
            continue
        for slot in obj.material_slots:
            if slot.material in mat_set:
                orig_mat = slot.material
                copy_mat = unbaked_copies.get(orig_mat)
                if copy_mat is None:
                    copy_mat = orig_mat.copy()
                    copy_mat.name = f"{orig_mat.name}_Dynamic"
                    unbaked_copies[orig_mat] = copy_mat
                slot.material = copy_mat

    # Ensure every target mesh has a primary UVMap first so AO_UV is always TEXCOORD_1
    for obj in meshes:
        if not obj.data.uv_layers:
            obj.data.uv_layers.new(name="UVMap")
        if "AO_UV" not in obj.data.uv_layers:
            obj.data.uv_layers.new(name="AO_UV")

    # Temporarily hide moving assemblies (rotors, sliders) so they don't stamp frozen shadows
    hidden_state = []
    for obj in hide_during_bake:
        if obj is None:
            continue
        hidden_state.append((obj, obj.hide_render, obj.hide_viewport))
        obj.hide_render = True
        obj.hide_viewport = True

    try:
        # Pack non-overlapping AO_UV islands across all target meshes
        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            obj.data.uv_layers.active = obj.data.uv_layers["AO_UV"]
            obj.select_set(True)

        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.018)
        bpy.ops.uv.pack_islands(margin=0.015)
        bpy.ops.object.mode_set(mode="OBJECT")

        ao_img = bpy.data.images.new(name=image_name, width=size, height=size, alpha=False)
        ao_img.colorspace_settings.name = "Non-Color"
        ao_img.generated_color = (1.0, 1.0, 1.0, 1.0)

        for mat in mats:
            attach_ao_texture_to_material(bpy, mat, ao_img, uv_layer_name="AO_UV")
            nt = mat.node_tree
            tex_node = nt.nodes.get("Baked_AO_Tex")
            if tex_node is not None:
                for n in nt.nodes:
                    n.select = False
                tex_node.select = True
                nt.nodes.active = tex_node

        scene = bpy.context.scene
        prev_engine = scene.render.engine
        prev_world = scene.world
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = samples
        scene.cycles.use_denoising = False

        bake_world = bpy.data.worlds.new(f"{image_name}_World")
        if hasattr(bake_world, "light_settings"):
            bake_world.light_settings.distance = distance
        scene.world = bake_world
        scene.render.bake.margin = 6
        scene.render.bake.use_clear = True

        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.bake(type="AO")

        ao_img.pack()

        scene.render.engine = prev_engine
        scene.world = prev_world
        bpy.data.worlds.remove(bake_world)
    finally:
        for obj, prev_render, prev_view in hidden_state:
            obj.hide_render = prev_render
            obj.hide_viewport = prev_view
        for obj in meshes:
            if obj.data.uv_layers:
                first_uv = obj.data.uv_layers.get("UVMap") or obj.data.uv_layers[0]
                obj.data.uv_layers.active = first_uv

    return ao_img


def attach_normal_texture_to_material(
    bpy,
    mat,
    normal_img,
    uv_layer_name: str = "UVMap",
    strength: float = 0.85,
) -> None:
    """Wire a tangent-space (+Y OpenGL) normal map into Principled BSDF Normal input."""
    if not mat.use_nodes or not mat.node_tree:
        return
    nt = mat.node_tree
    if nt.nodes.get("Baked_Normal_Tex") is not None:
        return
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None or "Normal" not in bsdf.inputs:
        return

    uv_node = nt.nodes.new("ShaderNodeUVMap")
    uv_node.uv_map = uv_layer_name
    uv_node.location = (-640, -480)

    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.name = "Baked_Normal_Tex"
    tex_node.image = normal_img
    tex_node.location = (-360, -480)

    nmap_node = nt.nodes.new("ShaderNodeNormalMap")
    nmap_node.space = "TANGENT"
    nmap_node.inputs["Strength"].default_value = strength
    nmap_node.location = (-120, -480)

    nt.links.new(uv_node.outputs["UV"], tex_node.inputs["Vector"])
    nt.links.new(tex_node.outputs["Color"], nmap_node.inputs["Color"])
    nt.links.new(nmap_node.outputs["Normal"], bsdf.inputs["Normal"])


def bake_static_normal_atlas(
    bpy,
    target_meshes: list,
    materials_to_wire: Iterable,
    image_name: str = "PVL_Baked_Normal",
    size: int = 1024,
    uv_layer_name: str = "AO_UV",
    strength: float = 0.78,
) -> object:
    """Bake Cycles tangent-space (+Y) micro-normal atlas across `target_meshes`."""
    meshes = [obj for obj in target_meshes if obj is not None and obj.type == "MESH"]
    if not meshes:
        return None
    mats = list(dict.fromkeys(m for m in materials_to_wire if m is not None))

    normal_img = bpy.data.images.new(name=image_name, width=size, height=size, alpha=False)
    normal_img.colorspace_settings.name = "Non-Color"
    normal_img.generated_color = (0.5, 0.5, 1.0, 1.0)

    for mat in mats:
        attach_normal_texture_to_material(
            bpy, mat, normal_img, uv_layer_name=uv_layer_name, strength=strength
        )
        nt = mat.node_tree
        tex_node = nt.nodes.get("Baked_Normal_Tex")
        if tex_node is not None:
            for n in nt.nodes:
                n.select = False
            tex_node.select = True
            nt.nodes.active = tex_node

    scene = bpy.context.scene
    prev_engine = scene.render.engine
    try:
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 16
        scene.render.bake.normal_space = "TANGENT"
        scene.render.bake.normal_r = "POS_X"
        scene.render.bake.normal_g = "POS_Y"
        scene.render.bake.normal_b = "POS_Z"
        scene.render.bake.margin = 6
        scene.render.bake.use_clear = True

        bpy.ops.object.select_all(action="DESELECT")
        for obj in meshes:
            if uv_layer_name in obj.data.uv_layers:
                obj.data.uv_layers.active = obj.data.uv_layers[uv_layer_name]
            obj.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.bake(type="NORMAL")
        normal_img.pack()
        return normal_img
    finally:
        scene.render.engine = prev_engine
        for obj in meshes:
            if obj.data.uv_layers:
                first_uv = obj.data.uv_layers.get("UVMap") or obj.data.uv_layers[0]
                obj.data.uv_layers.active = first_uv
