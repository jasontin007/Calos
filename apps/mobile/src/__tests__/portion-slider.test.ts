import { describe, expect, it } from 'vitest';
import {
  clampPortionMultiplier,
  formatMultiplier,
  snapPortionMultiplier,
} from '../services/portion-slider';

describe('portion slider', () => {
  it('snaps to 0.05 steps', () => {
    expect(snapPortionMultiplier(1.23)).toBe(1.25);
    expect(snapPortionMultiplier(0.82)).toBe(0.8);
    expect(snapPortionMultiplier(2.37)).toBe(2.35);
  });

  it('magnet-snaps near common portions', () => {
    expect(snapPortionMultiplier(0.55)).toBe(0.5);
    expect(snapPortionMultiplier(0.95)).toBe(1);
    expect(snapPortionMultiplier(1.45)).toBe(1.5);
    expect(snapPortionMultiplier(2.05)).toBe(2);
    expect(snapPortionMultiplier(1.25)).toBe(1.25);
  });

  it('clamps to 0.25–3 range', () => {
    expect(snapPortionMultiplier(0.1)).toBe(0.25);
    expect(snapPortionMultiplier(9)).toBe(3);
    expect(clampPortionMultiplier(9)).toBe(3);
    expect(clampPortionMultiplier(0.1)).toBe(0.25);
    expect(clampPortionMultiplier(Number.NaN)).toBe(1);
  });

  it('formats multiplier readout', () => {
    expect(formatMultiplier(1)).toBe('1x');
    expect(formatMultiplier(0.5)).toBe('0.5x');
    expect(formatMultiplier(1.25)).toBe('1.25x');
  });
});
