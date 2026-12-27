import { describe, expect, it } from 'vitest';
import {
  sliderCenterX,
  sliderRatioForValue,
  sliderRatioFromX,
  sliderTickLabelLeft,
} from '../services/slider-geometry';

describe('slider geometry', () => {
  it('maps portion snap points by value ratio, not evenly', () => {
    // Range 0.25–3: 0.5/1/1.5/2 are not evenly spaced.
    expect(sliderRatioForValue(0.5, 0.25, 3)).toBeCloseTo(0.0909, 4);
    expect(sliderRatioForValue(1, 0.25, 3)).toBeCloseTo(0.2727, 4);
    expect(sliderRatioForValue(1.5, 0.25, 3)).toBeCloseTo(0.4545, 4);
    expect(sliderRatioForValue(2, 0.25, 3)).toBeCloseTo(0.6364, 4);
  });

  it('insets thumb centre by radius at both ends', () => {
    expect(sliderCenterX(0, 300)).toBe(11);
    expect(sliderCenterX(1, 300)).toBe(289);
    expect(sliderCenterX(0.5, 300)).toBe(150);
  });

  it('touch x inverts centre mapping', () => {
    for (const ratio of [0, 0.0909, 0.2727, 0.5, 1]) {
      expect(sliderRatioFromX(sliderCenterX(ratio, 300), 300)).toBeCloseTo(
        ratio,
        4
      );
    }
    expect(sliderRatioFromX(-50, 300)).toBe(0);
    expect(sliderRatioFromX(999, 300)).toBe(1);
  });

  it('centres tick labels on their tick and clamps inside track', () => {
    const labelWidth = 40;
    // 1x tick centre at 11 + 0.2727 * 278 = 86.8; label left = centre - 20.
    expect(sliderTickLabelLeft(1, 0.25, 3, 300, labelWidth)).toBeCloseTo(
      66.8,
      1
    );
    // End labels clamp instead of spilling out.
    expect(sliderTickLabelLeft(0.25, 0.25, 3, 300, labelWidth)).toBe(0);
    expect(sliderTickLabelLeft(3, 0.25, 3, 300, labelWidth)).toBe(260);
  });
});
