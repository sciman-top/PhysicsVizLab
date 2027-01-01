export interface SwAssetEntry {
  url: string;
  bytes: number;
}

export interface PartitionedSwAssets {
  mode: 'full' | 'shell-lazy';
  totalBytes: number;
  precacheUrls: string[];
  lazyUrls: string[];
}

export const DEFAULT_MAX_FULL_PRECACHE_BYTES: number;

export function extractShellUrlsFromHtml(html: string): Set<string>;

export function partitionSwAssets(
  entries: SwAssetEntry[],
  options?: { maxFullPrecacheBytes?: number; shellUrls?: Iterable<string> },
): PartitionedSwAssets;

export function renderPrecacheSw(params: {
  version: string;
  precacheUrls: string[];
  mode?: 'full' | 'shell-lazy';
}): string;
