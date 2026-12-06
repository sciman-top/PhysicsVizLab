/**
 * Lightweight procedural Web Audio tactile feedback for physics lab apparatus (ADR-050).
 *
 * - Zero external audio assets (works 100% offline in single-file HTML).
 * - Zero Three.js / React dependencies (safe for 2D & 3D standalone lessons).
 * - Defaults to muted (`enabled = false`) for classroom courtesy; AudioContext is
 *   lazily instantiated only after the user explicitly enables sound.
 */

export type LabAudioController = {
  isEnabled: () => boolean;
  setEnabled: (enabled: boolean) => void;
  /** Subtle mechanical detent when toggling modes, views, or connections. */
  playSwitchClick: () => void;
  /** Soft metallic coil-step tick while sliding wiper P (throttled to prevent buzz). */
  playSliderStep: (normalizedP: number) => void;
  /** Sonification cue for thermal power P = I^2 R (pitch rises monotonically with heat). */
  playPowerPulse: (normalizedPower: number) => void;
  /** Dual-tone cue distinguishing normal vs reversed polarity / commutation swap. */
  playPolarityToggle: (reversed: boolean) => void;
  dispose: () => void;
};

type AudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export function createLabAudioController(initialEnabled = false): LabAudioController {
  let enabled = initialEnabled;
  let ctx: AudioContext | null = null;
  let lastTickMs = 0;

  const ensureContext = (): AudioContext | null => {
    if (!enabled || typeof window === 'undefined') return null;
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      return ctx;
    }
    const Ctor = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      return ctx;
    } catch {
      return null;
    }
  };

  const playTone = (freqStart: number, freqEnd: number, durationSec: number, peakGain: number) => {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.005);
  };

  const playSwitchClick = () => {
    if (!enabled) return;
    playTone(1080, 420, 0.032, 0.055);
  };

  const playSliderStep = (normalizedP: number) => {
    if (!enabled) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - lastTickMs < 38) return;
    lastTickMs = nowMs;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(normalizedP) ? normalizedP : 0.5));
    const baseFreq = 640 + clamped * 320;
    playTone(baseFreq, baseFreq * 0.72, 0.022, 0.038);
  };

  const playPowerPulse = (normalizedPower: number) => {
    if (!enabled) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - lastTickMs < 55) return;
    lastTickMs = nowMs;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(normalizedPower) ? normalizedPower : 0));
    const freq = 260 + clamped * 560;
    playTone(freq, freq * 1.06, 0.045, 0.036);
  };

  const playPolarityToggle = (reversed: boolean) => {
    if (!enabled) return;
    if (reversed) {
      playTone(620, 410, 0.055, 0.048);
    } else {
      playTone(430, 660, 0.055, 0.048);
    }
  };

  const setEnabled = (next: boolean) => {
    enabled = next;
    if (enabled) {
      ensureContext();
    }
  };

  const dispose = () => {
    enabled = false;
    if (ctx) {
      const closing = ctx;
      ctx = null;
      void closing.close().catch(() => {});
    }
  };

  return {
    isEnabled: () => enabled,
    setEnabled,
    playSwitchClick,
    playSliderStep,
    playPowerPulse,
    playPolarityToggle,
    dispose,
  };
}
