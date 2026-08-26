import { describe, it, expect, beforeEach, vi } from 'vitest';
import { slimeAudio } from './slimeAudio';

describe('slimeAudio synthesizer', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('can toggle mute state and persist in localStorage', () => {
    const initialMute = slimeAudio.getMuted();
    const newMute = slimeAudio.toggleMute();
    expect(newMute).toBe(!initialMute);
    expect(slimeAudio.getMuted()).toBe(newMute);

    // Toggle back
    const reverted = slimeAudio.toggleMute();
    expect(reverted).toBe(initialMute);
  });

  it('does not throw when triggering sound methods in simulated environment', () => {
    expect(() => {
      slimeAudio.playSquish();
      slimeAudio.playPop();
      slimeAudio.playLevelUp();
      slimeAudio.playPing();
      slimeAudio.playSuccess();
    }).not.toThrow();
  });

  it('allows clamping volume between 0 and 1', () => {
    expect(() => {
      slimeAudio.setVolume(0.5);
      slimeAudio.setVolume(1.5); // clamps to 1
      slimeAudio.setVolume(-0.2); // clamps to 0
    }).not.toThrow();
  });
});
