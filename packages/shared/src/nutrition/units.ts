import type { UnitSystem } from '../schemas/profile.js';
import { round1 } from './meal-math.js';

export const KG_TO_LB = 2.20462;
export const OZ_TO_G = 28.3495;
export const INCH_TO_CM = 2.54;

export function kgToLb(kg: number): number {
  return kg * KG_TO_LB;
}

export function lbToKg(lb: number): number {
  return lb / KG_TO_LB;
}

export function gToOz(g: number): number {
  return g / OZ_TO_G;
}

export function ozToG(oz: number): number {
  return oz * OZ_TO_G;
}

export function cmToFtIn(cm: number): { feet: number; inches: number } {
  const clampedCm = Math.max(0, cm);
  const rawInches = clampedCm / INCH_TO_CM;
  let feet = Math.floor(rawInches / 12);
  let inches = Math.round(rawInches % 12);
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  return { feet, inches };
}

export function ftInToCm(feet: number, inches: number): number {
  return (feet * 12 + inches) * INCH_TO_CM;
}

export function formatWeight(kg: number, unitSystem: UnitSystem): string {
  if (unitSystem === 'imperial') {
    return `${round1(kgToLb(kg)).toFixed(1)} lb`;
  }
  return `${round1(kg).toFixed(1)} kg`;
}

export function formatFoodMass(grams: number, unitSystem: UnitSystem): string {
  if (unitSystem === 'imperial') {
    return `${round1(gToOz(grams)).toFixed(1)} oz`;
  }
  return `${Math.round(grams)} g`;
}

export function formatHeight(cm: number, unitSystem: UnitSystem): string {
  if (unitSystem === 'imperial') {
    const { feet, inches } = cmToFtIn(cm);
    return `${feet}'${inches}"`;
  }
  return `${Math.round(cm)} cm`;
}
