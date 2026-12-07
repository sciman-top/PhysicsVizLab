"""Shared physically-based PBR material loader for Blender 4.2+/4.5 LTS scripts.

Reads `src/design/physicalMaterials.json` as the single source of truth shared
with Three.js (`src/design/materials.ts` & `src/render/studioLookDev.ts`),
eliminating hand-typed PBR magic numbers across apparatus builders.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[2]
REGISTRY_PATH = ROOT / "src" / "design" / "physicalMaterials.json"


def load_physical_materials_registry() -> dict[str, Any]:
    if not REGISTRY_PATH.exists():
        raise FileNotFoundError(f"Missing physical material registry: {REGISTRY_PATH}")
    return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))


def srgb_channel_to_linear(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected 6-digit hex color, got {hex_color!r}")
    r = srgb_channel_to_linear(int(cleaned[0:2], 16) / 255.0)
    g = srgb_channel_to_linear(int(cleaned[2:4], 16) / 255.0)
    b = srgb_channel_to_linear(int(cleaned[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def _get_or_create_gltf_settings_group(bpy):
    """Create the official Blender glTF 2.0 `glTF Material Output` node group for Thickness."""
    group_name = "glTF Material Output"
    group = bpy.data.node_groups.get(group_name)
    if group is None:
        group = bpy.data.node_groups.new(group_name, "ShaderNodeTree")
        if hasattr(group, "interface"):
            group.interface.new_socket(
                name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat"
            )
            group.interface.new_socket(
                name="Thickness", in_out="INPUT", socket_type="NodeSocketFloat"
            )
    return group


def create_principled_material(
    bpy,
    material_id: str,
    *,
    blender_name: str | None = None,
    registry: dict[str, Any] | None = None,
):
    """Create or update a Blender 4.x Principled BSDF material from the shared registry."""
    reg = registry if registry is not None else load_physical_materials_registry()
    materials = reg["materials"]
    if material_id not in materials:
        raise KeyError(
            f"Unknown physical material id {material_id!r}. Available: {sorted(materials.keys())}"
        )

    spec = materials[material_id]
    mat_name = blender_name or f"PVL_Mat_{material_id}"
    mat = bpy.data.materials.get(mat_name) or bpy.data.materials.new(name=mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (320, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    linear_rgba = hex_to_linear_rgba(spec["baseColor"])
    transmission = float(spec["transmission"])
    thickness = float(spec["thicknessMeters"])
    dispersion = float(spec.get("dispersion", 0.0))
    subsurface_weight = float(spec.get("subsurfaceWeight", 0.0))

    bsdf.inputs["Base Color"].default_value = linear_rgba
    bsdf.inputs["Metallic"].default_value = float(spec["metallic"])
    bsdf.inputs["Roughness"].default_value = float(spec["roughness"])
    if "IOR" in bsdf.inputs:
        bsdf.inputs["IOR"].default_value = float(spec["ior"])
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = float(spec["coatWeight"])
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = float(spec["coatRoughness"])
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface_weight
    if subsurface_weight > 0.0 and "Subsurface Scale" in bsdf.inputs:
        bsdf.inputs["Subsurface Scale"].default_value = 0.008

    # Khronos glTF 2.0 best practice: opaque closed solids use single-sided backface culling;
    # transmissive solids stay double-sided and carry KHR_materials_volume thickness.
    mat.use_backface_culling = transmission <= 0.0

    if transmission > 0.0 and thickness > 0.0:
        if hasattr(mat, "use_raytrace_refraction"):
            mat.use_raytrace_refraction = True
        if hasattr(mat, "thickness_mode"):
            mat.thickness_mode = "SLAB"
        vol = nt.nodes.new("ShaderNodeVolumeAbsorption")
        vol.location = (0, -240)
        vol.inputs["Color"].default_value = linear_rgba
        # Density = 0.0 keeps EEVEE Next & Cycles crystal-clear while still letting
        # Blender's glTF exporter emit KHR_materials_volume with exact thicknessFactor.
        vol.inputs["Density"].default_value = 0.0
        nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])

        gltf_node = nt.nodes.new("ShaderNodeGroup")
        gltf_node.node_tree = _get_or_create_gltf_settings_group(bpy)
        gltf_node.location = (0, -420)
        if "Thickness" in gltf_node.inputs:
            gltf_node.inputs["Thickness"].default_value = thickness

    # Store provenance metadata on material custom properties for downstream audits
    mat["pvl_material_id"] = material_id
    mat["pvl_material_category"] = spec["category"]
    mat["pvl_material_ior"] = float(spec["ior"])
    mat["pvl_material_thickness_m"] = thickness
    mat["pvl_material_dispersion"] = dispersion
    mat["pvl_material_subsurface_weight"] = subsurface_weight
    return mat
