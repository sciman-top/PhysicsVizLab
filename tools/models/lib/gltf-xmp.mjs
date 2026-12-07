/**
 * Zero-dependency Khronos glTF 2.0 `KHR_xmp_json_ld` metadata codec & injector (ADR-054).
 *
 * Implements the official Khronos 3D Commerce / glTF 2.0 `KHR_xmp_json_ld` extension
 * using standard Dublin Core (`dc`), Adobe XMP Rights (`xmpRights`), and Khronos
 * Model 3D (`model3d`) namespaces sourced from `src/design/attribution.json`.
 *
 * Operates directly on the GLB 2.0 JSON chunk so embedded BIN buffers (meshes,
 * PBR textures, blind DCT watermarks, ORM channels) remain byte-for-byte intact.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ATTRIBUTION = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../src/design/attribution.json', import.meta.url)), 'utf-8'),
);

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a; // "JSON"

export const KHR_XMP_EXTENSION = 'KHR_xmp_json_ld';

export function parseGlbChunks(glbBytes) {
  const buf = Buffer.isBuffer(glbBytes) ? glbBytes : Buffer.from(glbBytes);
  if (buf.length < 20) {
    throw new Error(`Invalid GLB: buffer too short (${buf.length} bytes)`);
  }
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const declaredLength = buf.readUInt32LE(8);
  if (magic !== GLB_MAGIC || version !== GLB_VERSION) {
    throw new Error(`Invalid GLB header: magic=0x${magic.toString(16)}, version=${version}`);
  }
  if (declaredLength > buf.length) {
    throw new Error(`Truncated GLB: header=${declaredLength}, actual=${buf.length}`);
  }

  let offset = 12;
  let jsonChunk = null;
  const extraChunks = [];
  while (offset + 8 <= declaredLength) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const chunkData = buf.subarray(offset + 8, offset + 8 + chunkLen);
    offset += 8 + chunkLen;
    if (chunkType === CHUNK_JSON && jsonChunk === null) {
      jsonChunk = JSON.parse(chunkData.toString('utf-8').trim());
    } else {
      extraChunks.push({ type: chunkType, data: Buffer.from(chunkData) });
    }
  }
  if (!jsonChunk) {
    throw new Error('GLB does not contain a JSON chunk');
  }
  return { json: jsonChunk, extraChunks };
}

export function buildGlbFromChunks(json, extraChunks) {
  const rawJson = Buffer.from(JSON.stringify(json), 'utf-8');
  const jsonPad = (4 - (rawJson.length % 4)) % 4;
  const jsonBuf = jsonPad === 0 ? rawJson : Buffer.concat([rawJson, Buffer.alloc(jsonPad, 0x20)]);

  const normalizedExtras = extraChunks.map(({ type, data }) => {
    const pad = (4 - (data.length % 4)) % 4;
    const padded = pad === 0 ? data : Buffer.concat([data, Buffer.alloc(pad, 0x00)]);
    return { type, data: padded };
  });

  const totalLength = 12 + 8 + jsonBuf.length + normalizedExtras.reduce((sum, c) => sum + 8 + c.data.length, 0);
  const out = Buffer.alloc(totalLength);
  out.writeUInt32LE(GLB_MAGIC, 0);
  out.writeUInt32LE(GLB_VERSION, 4);
  out.writeUInt32LE(totalLength, 8);

  let offset = 12;
  out.writeUInt32LE(jsonBuf.length, offset);
  out.writeUInt32LE(CHUNK_JSON, offset + 4);
  jsonBuf.copy(out, offset + 8);
  offset += 8 + jsonBuf.length;

  for (const chunk of normalizedExtras) {
    out.writeUInt32LE(chunk.data.length, offset);
    out.writeUInt32LE(chunk.type, offset + 4);
    chunk.data.copy(out, offset + 8);
    offset += 8 + chunk.data.length;
  }

  return out;
}

export function buildStandardXmpPacket({ title, description = '' }) {
  return {
    '@context': {
      dc: 'http://purl.org/dc/elements/1.1/',
      xmpRights: 'http://ns.adobe.com/xap/1.0/rights/',
      model3d: 'https://schema.khronos.org/model3d/xsd/1.0/',
    },
    'dc:title': { 'x-default': title },
    'dc:creator': { '@list': [ATTRIBUTION.author.metaAuthor] },
    ...(description ? { 'dc:description': { 'x-default': description } } : {}),
    'dc:rights': { 'x-default': ATTRIBUTION.licenses.assetCopyright },
    'dc:source': ATTRIBUTION.repositoryUrl,
    'xmpRights:Marked': true,
    'xmpRights:WebStatement': ATTRIBUTION.licenses.content.url,
    'model3d:spdxLicense': ATTRIBUTION.licenses.content.spdx,
  };
}

/**
 * Inject or update the standard `KHR_xmp_json_ld` attribution packet on a GLB buffer.
 */
export function injectGltfXmpMetadata(glbBytes, { title, description = '' }) {
  const { json, extraChunks } = parseGlbChunks(glbBytes);
  const packet = buildStandardXmpPacket({ title, description });

  const extensionsUsed = Array.isArray(json.extensionsUsed) ? [...json.extensionsUsed] : [];
  if (!extensionsUsed.includes(KHR_XMP_EXTENSION)) {
    extensionsUsed.push(KHR_XMP_EXTENSION);
  }
  json.extensionsUsed = extensionsUsed;

  json.extensions = {
    ...(json.extensions ?? {}),
    [KHR_XMP_EXTENSION]: {
      packets: [packet],
    },
  };

  json.asset = {
    ...(json.asset ?? { version: '2.0' }),
    copyright: ATTRIBUTION.licenses.assetCopyright,
    extensions: {
      ...(json.asset?.extensions ?? {}),
      [KHR_XMP_EXTENSION]: { packet: 0 },
    },
  };

  return buildGlbFromChunks(json, extraChunks);
}

/**
 * Extract & audit the `KHR_xmp_json_ld` root asset metadata from a GLB buffer.
 */
export function inspectGltfXmpMetadata(glbBytes) {
  const { json } = parseGlbChunks(glbBytes);
  const declared = Array.isArray(json.extensionsUsed) && json.extensionsUsed.includes(KHR_XMP_EXTENSION);
  const packets = json.extensions?.[KHR_XMP_EXTENSION]?.packets;
  const assetPacketIdx = json.asset?.extensions?.[KHR_XMP_EXTENSION]?.packet;
  const packet = (
    Array.isArray(packets)
    && Number.isInteger(assetPacketIdx)
    && assetPacketIdx >= 0
    && assetPacketIdx < packets.length
  ) ? packets[assetPacketIdx] : null;

  const creators = Array.isArray(packet?.['dc:creator']?.['@list']) ? packet['dc:creator']['@list'] : [];
  const rights = typeof packet?.['dc:rights'] === 'string'
    ? packet['dc:rights']
    : (packet?.['dc:rights']?.['x-default'] ?? '');
  const spdxLicense = packet?.['model3d:spdxLicense'] ?? '';
  const marked = packet?.['xmpRights:Marked'] === true;
  const webStatement = packet?.['xmpRights:WebStatement'] ?? '';
  const title = typeof packet?.['dc:title'] === 'string'
    ? packet['dc:title']
    : (packet?.['dc:title']?.['x-default'] ?? '');

  const missing = [];
  if (!declared) missing.push('extensionsUsed:KHR_xmp_json_ld');
  if (!packet) missing.push('asset.extensions.KHR_xmp_json_ld.packet');
  if (!creators.includes(ATTRIBUTION.author.metaAuthor)) missing.push('dc:creator');
  for (const token of ATTRIBUTION.licenses.requiredAssetCopyrightTokens) {
    if (!rights.includes(token)) missing.push(`dc:rights:${token}`);
  }
  if (!marked) missing.push('xmpRights:Marked');
  if (webStatement !== ATTRIBUTION.licenses.content.url) missing.push('xmpRights:WebStatement');
  if (spdxLicense !== ATTRIBUTION.licenses.content.spdx) missing.push('model3d:spdxLicense');

  return {
    passed: missing.length === 0,
    declared,
    packetIndex: assetPacketIdx ?? null,
    title,
    creators,
    rights,
    marked,
    webStatement,
    spdxLicense,
    missing,
  };
}
