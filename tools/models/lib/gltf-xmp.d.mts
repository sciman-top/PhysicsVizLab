export const KHR_XMP_EXTENSION: string;

export function buildStandardXmpPacket(options: {
  title: string;
  description?: string;
}): Record<string, unknown>;

export function injectGltfXmpMetadata(
  glbBytes: Buffer | Uint8Array,
  options: { title: string; description?: string },
): Buffer;

export function inspectGltfXmpMetadata(glbBytes: Buffer | Uint8Array): {
  passed: boolean;
  declared: boolean;
  packetIndex: number | null;
  title: string;
  creators: string[];
  rights: string;
  marked: boolean;
  webStatement: string;
  spdxLicense: string;
  missing: string[];
};
