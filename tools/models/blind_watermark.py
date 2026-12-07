"""8x8 Block-DCT Mid-Frequency Blind Forensic Watermark (Python Encoder/Decoder).

Architecture (aligned with `tools/models/lib/blind-watermark.mjs` for cross-runtime
Node.js verification without Python/NumPy in CI):
  - Color space: BT.601 luminance Y = 0.299 R + 0.587 G + 0.114 B; embeds purely
    as delta-Y added equally to R, G, B so chrominance never drifts.
  - Transform: Orthonormal 8x8 2D DCT-II (`C @ block @ C.T`) on non-overlapping
    8x8 blocks.
  - Modulation: Pairwise low-mid-frequency differential modulation on symmetric
    coefficients `(1, 2)` and `(2, 1)` (JPEG resilience sweet spot: invisible
    to HVS, resilient to JPEG QF>=75 re-encoding and lossless PNG/GLB repacking).
  - Key separation: Authoring/release machines may inject a private secret seed
    via the `PVL_WATERMARK_SEED` environment variable (never logged or committed);
    when unset, falls back to the public default seed in `attribution.json` for
    reproducible open-source CI verification.
  - Frame format (16 bytes = 128 bits):
      [0..1]   Magic ASCII "PV" (0x50, 0x56)
      [2..13]  12-byte ASCII payload (padded with NUL if shorter)
      [14..15] CRC-16-CCITT (poly 0x1021, init 0xFFFF) big-endian
  - Spreading: Deterministic SHA-256-seeded permutation across all 8x8 blocks
    with cyclic redundancy + soft-clamped majority voting on extraction.

Non-restrictive compliance: complies with CC BY-NC-SA 4.0 Section 2(a)(5)(B)
as a transparent, open-specification provenance watermark (zero DRM or locking).

CLI usage:
  python tools/models/blind_watermark.py extract <image.png|image.jpg>
  python tools/models/blind_watermark.py self-test <image.png>
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import os
import sys
from pathlib import Path

import numpy as np
from PIL import Image, PngImagePlugin

ROOT = Path(__file__).resolve().parents[2]
ATTRIBUTION = json.loads((ROOT / "src" / "design" / "attribution.json").read_text(encoding="utf-8"))
WM_SPEC = ATTRIBUTION["forensicWatermark"]

DEFAULT_PAYLOAD: str = WM_SPEC["payload"]
DEFAULT_SEED: str = WM_SPEC["seed"]
DEFAULT_DELTA: float = float(WM_SPEC["delta"])
ENV_SEED_VAR = "PVL_WATERMARK_SEED"
FRAME_BYTES = 16
FRAME_BITS = FRAME_BYTES * 8
PAIR_A = (1, 2)
PAIR_B = (2, 1)


def resolve_watermark_seed(override: str | None = None) -> tuple[str, str]:
    """Resolve active forensic seed without ever exposing secret values in logs.

    Priority: explicit argument > `PVL_WATERMARK_SEED` env var > public default seed.
    """
    if override is not None and override.strip():
        mode = "default" if override.strip() == DEFAULT_SEED else "custom-arg"
        return override.strip(), mode
    env_seed = os.environ.get(ENV_SEED_VAR, "").strip()
    if env_seed:
        mode = "default" if env_seed == DEFAULT_SEED else "custom-env"
        return env_seed, mode
    return DEFAULT_SEED, "default"


def _build_dct_matrix() -> np.ndarray:
    c = np.zeros((8, 8), dtype=np.float64)
    for k in range(8):
        alpha = math.sqrt(1.0 / 8.0) if k == 0 else math.sqrt(2.0 / 8.0)
        for n in range(8):
            c[k, n] = alpha * math.cos(math.pi * (2 * n + 1) * k / 16.0)
    return c


DCT8 = _build_dct_matrix()
IDCT8 = DCT8.T


def crc16_ccitt(data: bytes) -> int:
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return crc


def encode_frame_bits(payload: str) -> list[int]:
    raw = payload.encode("ascii")
    if len(raw) > 12:
        raise ValueError(f"Forensic payload must be <= 12 ASCII bytes, got {len(raw)}")
    body = b"PV" + raw.ljust(12, b"\x00")
    crc = crc16_ccitt(body)
    frame = body + crc.to_bytes(2, "big")
    bits: list[int] = []
    for byte in frame:
        for shift in range(7, -1, -1):
            bits.append((byte >> shift) & 1)
    return bits


def decode_frame_bits(bits: list[int]) -> dict:
    if len(bits) != FRAME_BITS:
        return {"valid": False, "reason": f"expected {FRAME_BITS} bits, got {len(bits)}"}
    out = bytearray(FRAME_BYTES)
    for i in range(FRAME_BYTES):
        val = 0
        for b in range(8):
            val = (val << 1) | (1 if bits[i * 8 + b] else 0)
        out[i] = val
    magic = bytes(out[0:2])
    body = bytes(out[0:14])
    expected_crc = int.from_bytes(out[14:16], "big")
    actual_crc = crc16_ccitt(body)
    valid = magic == b"PV" and actual_crc == expected_crc
    payload_str = bytes(out[2:14]).rstrip(b"\x00").decode("ascii", errors="replace")
    return {
        "valid": valid,
        "magic": magic.decode("ascii", errors="replace"),
        "payload": payload_str,
        "crcExpected": f"{expected_crc:04x}",
        "crcActual": f"{actual_crc:04x}",
    }


def deterministic_permutation(count: int, seed: str) -> list[int]:
    """Cross-language Fisher-Yates permutation driven by SHA-256 counter blocks."""
    arr = list(range(count))
    counter = 0
    buf = b""
    offset = 0
    seed_bytes = seed.encode("utf-8")

    def next_u32() -> int:
        nonlocal counter, buf, offset
        if offset + 4 > len(buf):
            buf = hashlib.sha256(seed_bytes + counter.to_bytes(4, "big")).digest()
            counter += 1
            offset = 0
        val = int.from_bytes(buf[offset : offset + 4], "big")
        offset += 4
        return val

    for i in range(count - 1, 0, -1):
        j = next_u32() % (i + 1)
        arr[i], arr[j] = arr[j], arr[i]
    return arr


def build_png_metadata(title: str) -> PngImagePlugin.PngInfo:
    info = PngImagePlugin.PngInfo()
    info.add_text("Title", title)
    info.add_text("Author", ATTRIBUTION["author"]["metaAuthor"])
    info.add_text("Copyright", ATTRIBUTION["licenses"]["assetCopyright"])
    info.add_text("License", f'{ATTRIBUTION["licenses"]["content"]["name"]} ({ATTRIBUTION["licenses"]["content"]["url"]})')
    info.add_text("Software", "PhysicsVizLab tools/models/render-nameplates.py")
    return info


def embed_watermark(
    img: Image.Image,
    payload: str = DEFAULT_PAYLOAD,
    seed: str | None = None,
    delta: float = DEFAULT_DELTA,
) -> tuple[Image.Image, dict]:
    """Embed 128-bit blind DCT watermark into RGB image luminance channel."""
    active_seed, seed_mode = resolve_watermark_seed(seed)
    rgb = img.convert("RGB")
    arr = np.asarray(rgb, dtype=np.float64)
    h, w, _ = arr.shape
    bh = h // 8
    bw = w // 8
    total_blocks = bh * bw
    if total_blocks < FRAME_BITS:
        raise ValueError(f"Image {w}x{h} has only {total_blocks} 8x8 blocks; need >= {FRAME_BITS}")

    bits = encode_frame_bits(payload)
    perm = deterministic_permutation(total_blocks, active_seed)
    usable = (total_blocks // FRAME_BITS) * FRAME_BITS

    y_orig = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
    y_mod = y_orig.copy()

    # Keep small safety margin above delta so uint8 rounding preserves sign & strength
    target = delta * 1.15
    u1, v1 = PAIR_A
    u2, v2 = PAIR_B

    for k in range(usable):
        blk_idx = perm[k]
        bit = bits[k % FRAME_BITS]
        by = (blk_idx // bw) * 8
        bx = (blk_idx % bw) * 8
        block = y_mod[by : by + 8, bx : bx + 8]
        dct = DCT8 @ block @ IDCT8
        a = dct[u1, v1]
        b = dct[u2, v2]
        diff = a - b
        if bit == 1 and diff < target:
            adj = (target - diff) * 0.5
            dct[u1, v1] = a + adj
            dct[u2, v2] = b - adj
        elif bit == 0 and diff > -target:
            adj = (target + diff) * 0.5
            dct[u1, v1] = a - adj
            dct[u2, v2] = b + adj
        y_mod[by : by + 8, bx : bx + 8] = IDCT8 @ dct @ DCT8

    dy = y_mod - y_orig
    out_arr = np.clip(np.round(arr + dy[:, :, None]), 0, 255).astype(np.uint8)
    mse = float(np.mean((out_arr.astype(np.float64) - arr) ** 2))
    psnr = 99.0 if mse <= 1e-12 else 10.0 * math.log10((255.0 * 255.0) / mse)
    out_img = Image.fromarray(out_arr, mode="RGB")
    return out_img, {
        "width": w,
        "height": h,
        "blocks": total_blocks,
        "copiesPerBit": usable // FRAME_BITS,
        "delta": delta,
        "seedMode": seed_mode,
        "psnrDb": round(psnr, 2),
    }


def extract_watermark(
    img: Image.Image,
    seed: str | None = None,
    delta: float = DEFAULT_DELTA,
) -> dict:
    """Blindly extract 128-bit DCT watermark from any RGB/RGBA image (PNG/JPEG)."""
    active_seed, seed_mode = resolve_watermark_seed(seed)
    rgb = img.convert("RGB")
    arr = np.asarray(rgb, dtype=np.float64)
    h, w, _ = arr.shape
    bh = h // 8
    bw = w // 8
    total_blocks = bh * bw
    if total_blocks < FRAME_BITS:
        return {"valid": False, "reason": f"image too small ({w}x{h})", "seedMode": seed_mode}

    perm = deterministic_permutation(total_blocks, active_seed)
    usable = (total_blocks // FRAME_BITS) * FRAME_BITS
    y = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]

    scores = [0.0] * FRAME_BITS
    pos_votes = [0] * FRAME_BITS
    copies = usable // FRAME_BITS
    clip_lim = delta * 2.0
    u1, v1 = PAIR_A
    u2, v2 = PAIR_B

    for k in range(usable):
        blk_idx = perm[k]
        bit_idx = k % FRAME_BITS
        by = (blk_idx // bw) * 8
        bx = (blk_idx % bw) * 8
        block = y[by : by + 8, bx : bx + 8]
        dct = DCT8 @ block @ IDCT8
        diff = float(dct[u1, v1] - dct[u2, v2])
        if diff >= 0.0:
            pos_votes[bit_idx] += 1
        scores[bit_idx] += max(-clip_lim, min(clip_lim, diff))

    bits = [1 if s >= 0.0 else 0 for s in scores]
    decoded = decode_frame_bits(bits)
    agreement = [
        (pos_votes[i] if bits[i] == 1 else copies - pos_votes[i]) / copies
        for i in range(FRAME_BITS)
    ]
    decoded["copiesPerBit"] = copies
    decoded["seedMode"] = seed_mode
    decoded["confidence"] = round(sum(agreement) / len(agreement), 4)
    return decoded


def main() -> None:
    if len(sys.argv) < 3 or sys.argv[1] not in ("extract", "self-test"):
        print("Usage: python tools/models/blind_watermark.py <extract|self-test> <image_path>")
        sys.exit(1)

    cmd = sys.argv[1]
    img_path = Path(sys.argv[2])
    img = Image.open(img_path)

    if cmd == "extract":
        res = extract_watermark(img)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        sys.exit(0 if res.get("valid") else 1)

    # self-test: verify lossless PNG extraction AND JPEG QF=75 survival
    lossless = extract_watermark(img)
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="JPEG", quality=75)
    buf.seek(0)
    jpeg_res = extract_watermark(Image.open(buf))
    report = {"file": str(img_path), "lossless": lossless, "jpegQf75": jpeg_res}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    ok = (
        lossless.get("valid")
        and lossless.get("payload") == DEFAULT_PAYLOAD
        and jpeg_res.get("valid")
        and jpeg_res.get("payload") == DEFAULT_PAYLOAD
    )
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
