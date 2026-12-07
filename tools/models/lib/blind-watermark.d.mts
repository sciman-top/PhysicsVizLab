export const FORENSIC_PAYLOAD: string;
export const FORENSIC_SEED: string;
export const FORENSIC_DELTA: number;
export const FORENSIC_SEED_ENV_VAR: string;

export function resolveWatermarkSeed(override?: string): {
  seed: string;
  seedMode: 'default' | 'custom-env' | 'custom-arg';
};

export function decodePngRgb(pngBytes: Buffer | Uint8Array): {
  width: number;
  height: number;
  channels: number;
  rgb: Uint8Array;
  textChunks: Record<string, string>;
};

export function extractBlindWatermarkFromPng(
  pngBytes: Buffer | Uint8Array,
  options?: { seed?: string; delta?: number },
): {
  valid: boolean;
  magic?: string;
  payload?: string;
  crcExpected?: string;
  crcActual?: string;
  width: number;
  height: number;
  copiesPerBit?: number;
  seedMode?: 'default' | 'custom-env' | 'custom-arg';
  confidence?: number;
  textChunks?: Record<string, string>;
  reason?: string;
};

export function inspectOrmEtchingChannel(
  pngBytes: Buffer | Uint8Array,
  region: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    etchedRoughMin: number;
    minRoughSpan?: number;
    minEtchedPixels?: number;
  },
): {
  passed: boolean;
  width: number;
  height: number;
  minRough: number;
  maxRough: number;
  roughSpan: number;
  minMetal: number;
  maxMetal: number;
  metalSpan: number;
  etchedPixels: number;
  etchedRatio: number;
};
