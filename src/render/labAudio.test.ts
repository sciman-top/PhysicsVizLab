import { describe, expect, it } from 'vitest';
import { createLabAudioController } from './labAudio';

describe('labAudio procedural controller (ADR-050)', () => {
  it('defaults to muted and degrades gracefully in headless environments without Web Audio', () => {
    const audio = createLabAudioController();
    expect(audio.isEnabled()).toBe(false);

    // Safe no-ops while muted
    expect(() => audio.playSwitchClick()).not.toThrow();
    expect(() => audio.playSliderStep(0.5)).not.toThrow();
    expect(() => audio.playPowerPulse(0.6)).not.toThrow();
    expect(() => audio.playPolarityToggle(true)).not.toThrow();

    // Toggling enabled in Node/headless environment never throws
    audio.setEnabled(true);
    expect(audio.isEnabled()).toBe(true);
    expect(() => audio.playSwitchClick()).not.toThrow();
    expect(() => audio.playSliderStep(0.25)).not.toThrow();
    expect(() => audio.playSliderStep(0.75)).not.toThrow();
    expect(() => audio.playPowerPulse(0.1)).not.toThrow();
    expect(() => audio.playPowerPulse(0.95)).not.toThrow();
    expect(() => audio.playPolarityToggle(false)).not.toThrow();
    expect(() => audio.playPolarityToggle(true)).not.toThrow();

    audio.dispose();
    expect(audio.isEnabled()).toBe(false);
  });
});
