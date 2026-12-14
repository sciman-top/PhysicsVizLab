/**
 * The one place the runtime reads the OS "reduce motion" request.
 *
 * Only *non-essential* motion yields to it: the page entrance animation (CSS)
 * and the spring flight of a camera reset (both 3D lessons). The motion that is
 * the lesson — a rotor turning, charges drifting, the eight-step assembly — is
 * teaching content, not decoration, and keeps running unchanged.
 *
 * The preference is read when a transition starts, never per frame: it is a
 * user setting, no lesson has a case for changing it mid-flight, and a
 * `matchMedia` call inside the render loop would allocate every frame. A
 * missing `window`/`matchMedia` (Node tests, old engines) means "not requested".
 */
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** The slice of `MediaQueryList` this module needs; a plain object works in tests. */
type MotionPreferenceSource = { matches: boolean };

function matchMotionPreference(): MotionPreferenceSource | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(REDUCED_MOTION_QUERY);
}

/** True when the user asked the OS to reduce non-essential motion. */
export function prefersReducedMotion(source: MotionPreferenceSource | null = matchMotionPreference()): boolean {
  return source?.matches === true;
}
