/**
 * Safe URL query/hash preset parser & builder for classroom host integration
 * (Seewo interactive whiteboard / PowerPoint deep-link slides, ADR-058).
 *
 * Reads parameters from `window.location.search` first, falling back to
 * `window.location.hash` (so both `lesson.html?u=20&f=10` and
 * `index.html#scene=convex-lens&u=20&f=10` work identically offline).
 */

export function readMergedUrlParams(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  hash: string = typeof window !== 'undefined' ? window.location.hash : '',
): URLSearchParams {
  const merged = new URLSearchParams();
  const hashClean = hash.replace(/^#\/?/, '');
  if (hashClean) {
    for (const [key, value] of new URLSearchParams(hashClean).entries()) {
      merged.set(key, value);
    }
  }
  if (search) {
    for (const [key, value] of new URLSearchParams(search).entries()) {
      merged.set(key, value);
    }
  }
  return merged;
}

function decimalPlacesOfStep(step: number): number {
  const s = String(step).toLowerCase();
  const [mantissa, expPart] = s.split('e');
  const fracLen = (mantissa?.split('.')[1] ?? '').length;
  const exp = expPart ? Number(expPart) : 0;
  return Math.max(0, Math.min(20, fracLen - exp));
}

export function readUrlNumber(
  params: URLSearchParams,
  key: string,
  fallback: number,
  bounds: { min: number; max: number; step?: number },
): number {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  const clamped = Math.max(bounds.min, Math.min(bounds.max, parsed));
  if (bounds.step && bounds.step > 0) {
    const snapped = Math.round((clamped - bounds.min) / bounds.step) * bounds.step + bounds.min;
    const decimals = decimalPlacesOfStep(bounds.step);
    return Number(Math.max(bounds.min, Math.min(bounds.max, snapped)).toFixed(decimals));
  }
  return clamped;
}

export function readUrlEnum<T extends string>(
  params: URLSearchParams,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = params.get(key);
  if (raw === null) return fallback;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

export function readUrlBoolean(
  params: URLSearchParams,
  key: string,
  fallback: boolean,
): boolean {
  const raw = params.get(key);
  if (raw === null) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'on') return true;
  if (normalized === '0' || normalized === 'false' || normalized === 'off') return false;
  return fallback;
}

export function buildPresetQueryString(
  entries: Record<string, string | number | boolean | null | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(entries)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'boolean') params.set(key, value ? '1' : '0');
    else params.set(key, String(value));
  }
  return params.toString();
}
