import { describe, expect, it } from 'vitest';
import {
  INCH_TO_CM,
  KG_TO_LB,
  OZ_TO_G,
  cmToFtIn,
  formatFoodMass,
  formatHeight,
  formatWeight,
  ftInToCm,
  gToOz,
  kgToLb,
  lbToKg,
  ozToG,
} from '../nutrition/units.js';

describe('units conversions and formatters', () => {
  it('converts kg <-> lb accurately', () => {
    expect(kgToLb(70)).toBeCloseTo(70 * KG_TO_LB, 5);
    expect(lbToKg(kgToLb(68.5))).toBeCloseTo(68.5, 5);
    expect(lbToKg(154.3234)).toBeCloseTo(70, 3);
  });

  it('converts g <-> oz accurately', () => {
    expect(gToOz(OZ_TO_G)).toBeCloseTo(1, 5);
    expect(ozToG(4)).toBeCloseTo(4 * OZ_TO_G, 5);
    expect(ozToG(gToOz(250))).toBeCloseTo(250, 5);
  });

  it('converts cm <-> ft/in including 12-inch carry-over', () => {
    expect(cmToFtIn(170)).toEqual({ feet: 5, inches: 7 });
    expect(cmToFtIn(182.88)).toEqual({ feet: 6, inches: 0 });
    // 182.8 cm -> 71.9685 in -> raw inches % 12 = 11.9685 -> rounds to 12 -> carries to 6 ft 0 in
    expect(cmToFtIn(182.8)).toEqual({ feet: 6, inches: 0 });
    // 152.3 cm -> 59.96 in -> 4 ft 12 in -> carries to 5 ft 0 in
    expect(cmToFtIn(152.3)).toEqual({ feet: 5, inches: 0 });
    expect(cmToFtIn(-10)).toEqual({ feet: 0, inches: 0 });

    expect(ftInToCm(5, 7)).toBeCloseTo(67 * INCH_TO_CM, 5);
    expect(ftInToCm(6, 0)).toBeCloseTo(72 * INCH_TO_CM, 5);
  });

  it('formats weight, food mass, and height for metric and imperial', () => {
    expect(formatWeight(68, 'metric')).toBe('68.0 kg');
    expect(formatWeight(68, 'imperial')).toBe('149.9 lb');

    expect(formatFoodMass(150.4, 'metric')).toBe('150 g');
    expect(formatFoodMass(283.495, 'imperial')).toBe('10.0 oz');

    expect(formatHeight(170, 'metric')).toBe('170 cm');
    expect(formatHeight(182.8, 'imperial')).toBe(`6'0"`);
  });
});
