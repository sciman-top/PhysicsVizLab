"""Shared physically-based PBR material loader for Blender 4.2+/4.5 LTS scripts.

Reads `src/design/physicalMaterials.json` as the single source of truth shared
with Three.js (`src/design/materials.ts` & `src/render/studioLookDev.ts`),
eliminating hand-typed PBR magic numbers across apparatus builders.
"""

from __future__ import annotations

import json
import math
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


def _assert_carrier_has_no_scalar_optics(spec: dict[str, Any], material_id: str) -> None:
    """Texture carriers wire textures only unless `allowCarrierCoat` is opted in.

    The carrier path never wires IOR / volume / subsurface scalars (keeping exported
    carriers free of unexpected KHR_materials_* extensions). When `allowCarrierCoat`
    is explicitly true, `coatWeight` and `coatRoughness` are wired onto Principled
    BSDF so enameled/nameplate metallic housings can carry a physical clearcoat.
    """
    allow_coat = bool(spec.get("allowCarrierCoat", False))
    disallowed_keys = (
        ("transmission", "thicknessMeters", "dispersion", "subsurfaceWeight")
        if allow_coat
        else (
            "coatWeight",
            "coatRoughness",
            "transmission",
            "thicknessMeters",
            "dispersion",
            "subsurfaceWeight",
        )
    )
    ignored = {
        key: spec.get(key, 0.0)
        for key in disallowed_keys
        if float(spec.get(key, 0.0)) != 0.0
    }
    if float(spec["ior"]) != 1.5 or ignored:
        raise ValueError(
            f"Material {material_id!r}: texture carriers apply textures only and do not wire "
            f"disallowed optical scalars (got ior={spec['ior']!r}, {ignored!r}). "
            "Remove those fields or set `allowCarrierCoat: true` for clearcoat carriers."
        )


def _generate_cast_iron_mr_image(bpy, size: int = 256):
    """256x256 glTF MetallicRoughness texture for deep matte-black cast iron (G=rough, B=metal).

    Byte-exact port of the former `build_rheostat_v3.make_cast_iron_mr_image`:
    the arithmetically identical expression sequence keeps the packed pixels and
    therefore the exported GLB texture bytes unchanged (ADR-064 follow-up).
    """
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


# Registry texture entries reference these generators via `textures.*.procedural`.
PROCEDURAL_TEXTURES = {
    "cast-iron-mr-256": _generate_cast_iron_mr_image,
}


def _load_registry_texture_image(bpy, texture_spec: dict[str, Any]):
    """Fail-closed load/pack of a version-controlled texture for a registry carrier.

    Missing files raise instead of silently dropping attribution so clean-machine
    rebuilds can never ship unmarked apparatus (`pnpm nameplates:build` first).
    """
    procedural_id = texture_spec.get("procedural")
    if procedural_id:
        generator = PROCEDURAL_TEXTURES.get(procedural_id)
        if generator is None:
            raise KeyError(
                f"Unknown procedural texture id {procedural_id!r}. Available: {sorted(PROCEDURAL_TEXTURES)}"
            )
        return generator(bpy)

    rel_path = texture_spec.get("path")
    if not rel_path:
        raise ValueError("Registry texture entry needs either 'path' or 'procedural'")
    image_path = ROOT / rel_path
    if not image_path.exists():
        raise FileNotFoundError(
            f"Missing required registry texture: {image_path}. "
            "Run `corepack pnpm nameplates:build` (python tools/models/render-nameplates.py) first."
        )
    img = bpy.data.images.load(str(image_path))
    img.name = texture_spec.get("blenderImageName") or image_path.stem
    img.colorspace_settings.name = texture_spec.get("colorSpace", "sRGB")
    img.pack()
    return img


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
    """Create or update a Blender 4.x Principled BSDF material from the shared registry.

    Registry entries with a `textures` block are GLB texture carriers: image nodes
    are linked exactly like the legacy `make_material` wiring (albedo -> Base Color,
    ORM G->Roughness / B->Metallic) so the exported material block stays identical.
    """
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
    base_color_linear = spec.get("baseColorLinear")
    if base_color_linear is not None:
        # Texture carriers pin the exact legacy socket default (bit-exact GLB factors).
        if len(base_color_linear) != 4:
            raise ValueError(
                f"Material {material_id!r}: baseColorLinear must have exactly 4 channels, "
                f"got {base_color_linear!r}"
            )
        linear_rgba = tuple(float(c) for c in base_color_linear)
    transmission = float(spec["transmission"])
    thickness = float(spec["thicknessMeters"])
    dispersion = float(spec.get("dispersion", 0.0))
    subsurface_weight = float(spec.get("subsurfaceWeight", 0.0))
    textures = spec.get("textures")

    bsdf.inputs["Base Color"].default_value = linear_rgba
    bsdf.inputs["Metallic"].default_value = float(spec["metallic"])
    bsdf.inputs["Roughness"].default_value = float(spec["roughness"])

    if textures:
        # GLB texture-carrier path (ADR-064 follow-up): mirror the legacy
        # `make_material` wiring exactly — albedo -> Base Color (sRGB image),
        # ORM -> Separate Color G->Roughness / B->Metallic (Non-Color image),
        # occlusion unlinked by default, and NO IOR/coat/volume scalar wiring so
        # the exporter emits no extra KHR_materials_* extensions, matching the
        # historical hand-built carrier materials.
        _assert_carrier_has_no_scalar_optics(spec, material_id)
        if spec.get("allowCarrierCoat"):
            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = float(spec.get("coatWeight", 0.0))
            if "Coat Roughness" in bsdf.inputs:
                bsdf.inputs["Coat Roughness"].default_value = float(spec.get("coatRoughness", 0.0))
        mat.diffuse_color = linear_rgba
        base_tex = textures.get("baseColor")
        if base_tex:
            tex_node = nt.nodes.new("ShaderNodeTexImage")
            tex_node.image = _load_registry_texture_image(bpy, base_tex)
            tex_node.location = (-320, 0)
            nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])

        mr_tex = textures.get("metallicRoughness")
        if mr_tex:
            mr_node = nt.nodes.new("ShaderNodeTexImage")
            mr_node.image = _load_registry_texture_image(bpy, mr_tex)
            mr_node.location = (-320, -240)
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            sep.location = (-80, -240)
            nt.links.new(mr_node.outputs["Color"], sep.inputs["Color"])
            nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
            if mr_tex.get("linkOcclusion"):
                gltf_node = nt.nodes.new("ShaderNodeGroup")
                gltf_node.node_tree = _get_or_create_gltf_settings_group(bpy)
                gltf_node.location = (0, -420)
                nt.links.new(sep.outputs["Red"], gltf_node.inputs["Occlusion"])
    else:
        if "IOR" in bsdf.inputs:
            bsdf.inputs["IOR"].default_value = float(spec["ior"])
        anisotropy = float(spec.get("anisotropy", 0.0))
        if anisotropy > 0.0 and "Anisotropic" in bsdf.inputs:
            bsdf.inputs["Anisotropic"].default_value = anisotropy
            if "Anisotropic Rotation" in bsdf.inputs:
                # Blender uses normalized [0, 1] turns for Anisotropic Rotation
                bsdf.inputs["Anisotropic Rotation"].default_value = (
                    float(spec.get("anisotropyRotation", 0.0)) / (2.0 * math.pi)
                ) % 1.0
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

    # Khronos glTF 2.0 best practice: opaque closed solids use single-sided backface culling;
    # transmissive solids stay double-sided and carry KHR_materials_volume thickness.
    # Registry entries may pin doubleSided explicitly (GLB texture carriers keep the
    # legacy double-sided wiring so the exported material block stays byte-identical).
    double_sided = bool(spec.get("doubleSided", transmission > 0.0))
    mat.use_backface_culling = not double_sided

    # Store provenance metadata on material custom properties for downstream audits
    mat["pvl_material_id"] = material_id
    mat["pvl_material_category"] = spec["category"]
    mat["pvl_material_ior"] = float(spec["ior"])
    mat["pvl_material_thickness_m"] = thickness
    mat["pvl_material_dispersion"] = dispersion
    mat["pvl_material_subsurface_weight"] = subsurface_weight
    return mat
