/**
 * Zero-dependency pure Node.js PNG decoder & 8x8 DCT mid-frequency blind
 * forensic watermark extractor (mirrors `tools/models/blind_watermark.py`).
 *
 * Enables `validate:model:v3`, `validate:model:dc-motor`, Vitest contract tests,
 * and GitHub Actions CI to mathematically decode & verify the embedded forensic
 * payload directly from PNG files or GLB-embedded image buffers without Python.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ATTRIBUTION = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../src/design/attribution.json', import.meta.url)), 'utf-8'),
);
const WM_SPEC = ATTRIBUTION.forensicWatermark;

export const FORENSIC_PAYLOAD = WM_SPEC.payload;
export const FORENSIC_SEED = WM_SPEC.seed;
export const FORENSIC_DELTA = Number(WM_SPEC.delta);
export const FORENSIC_SEED_ENV_VAR = 'PVL_WATERMARK_SEED';

/**
 * Resolve active watermark seed without leaking secret values into logs.
 * Priority: explicit override > `PVL_WATERMARK_SEED` env var > public default seed.
 */
export function resolveWatermarkSeed(override) {
  if (typeof override === 'string' && override.trim().length > 0) {
    const trimmed = override.trim();
    return { seed: trimmed, seedMode: trimmed === FORENSIC_SEED ? 'default' : 'custom-arg' };
  }
  const envSeed = process.env[FORENSIC_SEED_ENV_VAR]?.trim() ?? '';
  if (envSeed.length > 0) {
    return { seed: envSeed, seedMode: envSeed === FORENSIC_SEED ? 'default' : 'custom-env' };
  }
  return { seed: FORENSIC_SEED, seedMode: 'default' };
}

const FRAME_BYTES = 16;
const FRAME_BITS = FRAME_BYTES * 8;
const PAIR_A = [1, 2];
const PAIR_B = [2, 1];

const DCT8 = Array.from({ length: 8 }, (_, k) => {
  const alpha = k === 0 ? Math.sqrt(1 / 8) : Math.sqrt(2 / 8);
  return Float64Array.from({ length: 8 }, (_, n) => alpha * Math.cos((Math.PI * (2 * n + 1) * k) / 16));
});

function crc16Ccitt(bytes) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i += 1) {
      crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xffff) : ((crc << 1) & 0xffff);
    }
  }
  return crc;
}

function deterministicPermutation(count, seed) {
  const arr = new Int32Array(count);
  for (let i = 0; i < count; i += 1) arr[i] = i;
  const seedBuf = Buffer.from(seed, 'utf-8');
  let counter = 0;
  let buf = Buffer.alloc(0);
  let offset = 0;

  const nextU32 = () => {
    if (offset + 4 > buf.length) {
      const cBuf = Buffer.alloc(4);
      cBuf.writeUInt32BE(counter, 0);
      buf = createHash('sha256').update(seedBuf).update(cBuf).digest();
      counter += 1;
      offset = 0;
    }
    const v = buf.readUInt32BE(offset);
    offset += 4;
    return v;
  };

  for (let i = count - 1; i > 0; i -= 1) {
    const j = nextU32() % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit non-interlaced PNG (colorType 0/2/6: Gray, RGB, RGBA) into RGB bytes.
 */
export function decodePngRgb(pngBytes) {
  const buf = Buffer.isBuffer(pngBytes) ? pngBytes : Buffer.from(pngBytes);
  if (buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('Input buffer is not a valid PNG');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];
  const textChunks = {};

  let offset = 8;
  while (offset + 12 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'tEXt') {
      const nul = data.indexOf(0);
      if (nul > 0) {
        const key = data.subarray(0, nul).toString('latin1');
        const val = data.subarray(nul + 1).toString('latin1');
        textChunks[key] = val;
      }
    } else if (type === 'iTXt') {
      const nul1 = data.indexOf(0);
      if (nul1 > 0 && nul1 + 3 < data.length) {
        const key = data.subarray(0, nul1).toString('latin1');
        const compFlag = data[nul1 + 1];
        const nul2 = data.indexOf(0, nul1 + 3);
        const nul3 = nul2 >= 0 ? data.indexOf(0, nul2 + 1) : -1;
        if (nul3 >= 0) {
          const textData = data.subarray(nul3 + 1);
          textChunks[key] = (compFlag === 1 ? inflateSync(textData) : textData).toString('utf-8');
        }
      }
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || interlace !== 0) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, interlace=${interlace}`);
  }
  const channels = colorType === 2 ? 3 : colorType === 6 ? 4 : colorType === 0 ? 1 : 0;
  if (channels === 0) {
    throw new Error(`Unsupported PNG colorType=${colorType} (expected 0, 2, or 6)`);
  }

  const inflated = inflateSync(Buffer.concat(idatChunks));
  const stride = width * channels;
  const raw = new Uint8Array(height * stride);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = inflated[rowStart];
    const outStart = y * stride;
    const prevStart = (y - 1) * stride;

    for (let x = 0; x < stride; x += 1) {
      const filt = inflated[rowStart + 1 + x];
      const left = x >= channels ? raw[outStart + x - channels] : 0;
      const up = y > 0 ? raw[prevStart + x] : 0;
      const upLeft = y > 0 && x >= channels ? raw[prevStart + x - channels] : 0;
      let recon = filt;
      if (filter === 1) recon = (filt + left) & 0xff;
      else if (filter === 2) recon = (filt + up) & 0xff;
      else if (filter === 3) recon = (filt + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (filt + paethPredictor(left, up, upLeft)) & 0xff;
      else if (filter !== 0) throw new Error(`Unsupported PNG filter ${filter}`);
      raw[outStart + x] = recon;
    }
  }

  const rgb = new Uint8Array(width * height * 3);
  for (let p = 0; p < width * height; p += 1) {
    if (channels === 1) {
      const g = raw[p];
      rgb[p * 3] = g;
      rgb[p * 3 + 1] = g;
      rgb[p * 3 + 2] = g;
    } else {
      rgb[p * 3] = raw[p * channels];
      rgb[p * 3 + 1] = raw[p * channels + 1];
      rgb[p * 3 + 2] = raw[p * channels + 2];
    }
  }
  return { width, height, channels, rgb, textChunks };
}

function dctCoeffAt(yPlane, width, bx, by, u, v) {
  const cu = DCT8[u];
  const cv = DCT8[v];
  let sum = 0;
  for (let r = 0; r < 8; r += 1) {
    const rowBase = (by + r) * width + bx;
    let rowSum = 0;
    for (let c = 0; c < 8; c += 1) {
      rowSum += yPlane[rowBase + c] * cv[c];
    }
    sum += cu[r] * rowSum;
  }
  return sum;
}

/**
 * Extract and verify the 128-bit DCT blind forensic watermark from a PNG buffer.
 */
export function extractBlindWatermarkFromPng(
  pngBytes,
  { seed, delta = FORENSIC_DELTA } = {},
) {
  const { seed: activeSeed, seedMode } = resolveWatermarkSeed(seed);
  const { width, height, rgb, textChunks } = decodePngRgb(pngBytes);
  const bh = Math.floor(height / 8);
  const bw = Math.floor(width / 8);
  const totalBlocks = bh * bw;
  if (totalBlocks < FRAME_BITS) {
    return { valid: false, width, height, seedMode, reason: `image too small (${width}x${height})` };
  }

  const yPlane = new Float64Array(width * height);
  for (let i = 0, p = 0; i < width * height; i += 1, p += 3) {
    yPlane[i] = 0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2];
  }

  const perm = deterministicPermutation(totalBlocks, activeSeed);
  const usable = Math.floor(totalBlocks / FRAME_BITS) * FRAME_BITS;
  const copies = usable / FRAME_BITS;
  const scores = new Float64Array(FRAME_BITS);
  const posVotes = new Int32Array(FRAME_BITS);
  const clipLim = delta * 2.0;

  for (let k = 0; k < usable; k += 1) {
    const blkIdx = perm[k];
    const bitIdx = k % FRAME_BITS;
    const by = Math.floor(blkIdx / bw) * 8;
    const bx = (blkIdx % bw) * 8;
    const a = dctCoeffAt(yPlane, width, bx, by, PAIR_A[0], PAIR_A[1]);
    const b = dctCoeffAt(yPlane, width, bx, by, PAIR_B[0], PAIR_B[1]);
    const diff = a - b;
    if (diff >= 0) posVotes[bitIdx] += 1;
    scores[bitIdx] += Math.max(-clipLim, Math.min(clipLim, diff));
  }

  const frame = new Uint8Array(FRAME_BYTES);
  let agreementSum = 0;
  for (let i = 0; i < FRAME_BITS; i += 1) {
    const bit = scores[i] >= 0 ? 1 : 0;
    frame[i >> 3] = (frame[i >> 3] << 1) | bit;
    agreementSum += (bit === 1 ? posVotes[i] : copies - posVotes[i]) / copies;
  }

  const magic = Buffer.from(frame.subarray(0, 2)).toString('ascii');
  const expectedCrc = (frame[14] << 8) | frame[15];
  const actualCrc = crc16Ccitt(frame.subarray(0, 14));
  const payload = Buffer.from(frame.subarray(2, 14)).toString('ascii').replace(/\0+$/, '');
  const valid = magic === 'PV' && actualCrc === expectedCrc;

  return {
    valid,
    magic,
    payload,
    crcExpected: expectedCrc.toString(16).padStart(4, '0'),
    crcActual: actualCrc.toString(16).padStart(4, '0'),
    width,
    height,
    copiesPerBit: copies,
    seedMode,
    confidence: Number((agreementSum / FRAME_BITS).toFixed(4)),
    textChunks,
  };
}

/**
 * Inspect a glTF ORM (`metallicRoughnessTexture`) PNG to verify that laser-etched
 * attribution lettering creates genuine roughness/metallic channel modulation.
 */
export function inspectOrmEtchingChannel(pngBytes, region) {
  const { width, height, rgb } = decodePngRgb(pngBytes);
  const x0 = Math.max(0, Math.floor(width * region.x0));
  const y0 = Math.max(0, Math.floor(height * region.y0));
  const x1 = Math.min(width, Math.ceil(width * region.x1));
  const y1 = Math.min(height, Math.ceil(height * region.y1));

  let minRough = 255;
  let maxRough = 0;
  let minMetal = 255;
  let maxMetal = 0;
  let etchedPixels = 0;
  const total = Math.max(1, (x1 - x0) * (y1 - y0));

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const idx = (y * width + x) * 3;
      const g = rgb[idx + 1]; // glTF Roughness
      const b = rgb[idx + 2]; // glTF Metallic
      if (g < minRough) minRough = g;
      if (g > maxRough) maxRough = g;
      if (b < minMetal) minMetal = b;
      if (b > maxMetal) maxMetal = b;
      if (g >= region.etchedRoughMin) etchedPixels += 1;
    }
  }

  const roughSpan = maxRough - minRough;
  const metalSpan = maxMetal - minMetal;
  const etchedRatio = Number((etchedPixels / total).toFixed(4));
  const passed = roughSpan >= (region.minRoughSpan ?? 40) && etchedPixels >= (region.minEtchedPixels ?? 80);

  return {
    passed,
    width,
    height,
    minRough,
    maxRough,
    roughSpan,
    minMetal,
    maxMetal,
    metalSpan,
    etchedPixels,
    etchedRatio,
  };
}
