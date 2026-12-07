"""Pure-Python Khronos glTF 2.0 `KHR_xmp_json_ld` injector for Blender GLB exports (ADR-054).

Mirrors `tools/models/lib/gltf-xmp.mjs` so Blender headless rebuilds always emit
standard Khronos 3D Commerce XMP metadata directly in the exported `.glb` binary
without requiring Node.js post-processing.
"""

from __future__ import annotations

import json
import struct
from pathlib import Path

GLB_MAGIC = 0x46546C67
GLB_VERSION = 2
CHUNK_JSON = 0x4E4F534A
KHR_XMP_EXTENSION = "KHR_xmp_json_ld"


def inject_glb_xmp_metadata(glb_path: Path, attribution: dict, title: str, description: str = "") -> None:
    raw = glb_path.read_bytes()
    magic, version, declared_len = struct.unpack_from("<III", raw, 0)
    if magic != GLB_MAGIC or version != GLB_VERSION or declared_len > len(raw):
        raise ValueError(f"Invalid GLB header in {glb_path}")

    offset = 12
    gltf_json = None
    extra_chunks: list[tuple[int, bytes]] = []
    while offset + 8 <= declared_len:
        chunk_len, chunk_type = struct.unpack_from("<II", raw, offset)
        chunk_data = raw[offset + 8 : offset + 8 + chunk_len]
        offset += 8 + chunk_len
        if chunk_type == CHUNK_JSON and gltf_json is None:
            gltf_json = json.loads(chunk_data.decode("utf-8").strip())
        else:
            extra_chunks.append((chunk_type, chunk_data))

    if gltf_json is None:
        raise ValueError(f"Missing JSON chunk in {glb_path}")

    packet: dict = {
        "@context": {
            "dc": "http://purl.org/dc/elements/1.1/",
            "xmpRights": "http://ns.adobe.com/xap/1.0/rights/",
            "model3d": "https://schema.khronos.org/model3d/xsd/1.0/",
        },
        "dc:title": {"x-default": title},
        "dc:creator": {"@list": [attribution["author"]["metaAuthor"]]},
        "dc:rights": {"x-default": attribution["licenses"]["assetCopyright"]},
        "dc:source": attribution["repositoryUrl"],
        "xmpRights:Marked": True,
        "xmpRights:WebStatement": attribution["licenses"]["content"]["url"],
        "model3d:spdxLicense": attribution["licenses"]["content"]["spdx"],
    }
    if description:
        packet["dc:description"] = {"x-default": description}

    ext_used = list(gltf_json.get("extensionsUsed") or [])
    if KHR_XMP_EXTENSION not in ext_used:
        ext_used.append(KHR_XMP_EXTENSION)
    gltf_json["extensionsUsed"] = ext_used

    top_ext = dict(gltf_json.get("extensions") or {})
    top_ext[KHR_XMP_EXTENSION] = {"packets": [packet]}
    gltf_json["extensions"] = top_ext

    asset = dict(gltf_json.get("asset") or {"version": "2.0"})
    asset["copyright"] = attribution["licenses"]["assetCopyright"]
    asset_ext = dict(asset.get("extensions") or {})
    asset_ext[KHR_XMP_EXTENSION] = {"packet": 0}
    asset["extensions"] = asset_ext
    gltf_json["asset"] = asset

    json_bytes = json.dumps(gltf_json, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    json_pad = (4 - (len(json_bytes) % 4)) % 4
    if json_pad:
        json_bytes += b" " * json_pad

    padded_extras: list[tuple[int, bytes]] = []
    for c_type, c_data in extra_chunks:
        pad = (4 - (len(c_data) % 4)) % 4
        padded_extras.append((c_type, c_data + (b"\x00" * pad if pad else b"")))

    total_len = 12 + 8 + len(json_bytes) + sum(8 + len(d) for _, d in padded_extras)
    out = bytearray()
    out += struct.pack("<III", GLB_MAGIC, GLB_VERSION, total_len)
    out += struct.pack("<II", len(json_bytes), CHUNK_JSON)
    out += json_bytes
    for c_type, c_data in padded_extras:
        out += struct.pack("<II", len(c_data), c_type)
        out += c_data
    glb_path.write_bytes(bytes(out))
