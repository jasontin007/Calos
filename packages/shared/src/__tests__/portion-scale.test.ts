import { describe, expect, it } from 'vitest';
import {
  computeMealTotals,
  computeScaledItemValues,
} from '../nutrition/meal-math.js';
import {
  buildPortionLabelFromNumeric,
  computeBaseQuantity,
  computeMultiplierForPortionEdit,
  extractPortionUnit,
  formatPortionForMultiplier,
  formatQuantityNumber,
  parsePortionQuantity,
  parsePositivePortionNumber,
  resolvePortionEdit,
  sanitizePortionNumberInput,
  splitPortionParts,
  stepPortionQuantity,
} from '../nutrition/portion-scale.js';

describe('portion-scale utilities', () => {
  it('parses primary positive numeric quantity and preserves prefix/suffix', () => {
    expect(parsePortionQuantity('3捲')).toEqual({
      prefix: '',
      value: 3,
      suffix: '捲',
    });
    expect(parsePortionQuantity('1.5 碗')).toEqual({
      prefix: '',
      value: 1.5,
      suffix: ' 碗',
    });
    expect(parsePortionQuantity('約 2 顆')).toEqual({
      prefix: '約 ',
      value: 2,
      suffix: ' 顆',
    });
    expect(parsePortionQuantity('150g')).toEqual({
      prefix: '',
      value: 150,
      suffix: 'g',
    });
    expect(parsePortionQuantity('1 份 (100g)')).toEqual({
      prefix: '',
      value: 1,
      suffix: ' 份 (100g)',
    });

    expect(parsePortionQuantity('')).toBeNull();
    expect(parsePortionQuantity('0捲')).toBeNull();
    expect(parsePortionQuantity('小份')).toBeNull();
  });

  it('formats quantity numbers cleanly up to 2 decimals without trailing zeros', () => {
    expect(formatQuantityNumber(3)).toBe('3');
    expect(formatQuantityNumber(1.5)).toBe('1.5');
    expect(formatQuantityNumber(1.25)).toBe('1.25');
    expect(formatQuantityNumber(1.500001)).toBe('1.5');
    expect(formatQuantityNumber(0.25)).toBe('0.25');
  });

  it('doubles calories/macros/grams when editing "3捲" -> "6捲" and returns exact 1.0 on "6捲" -> "3捲"', () => {
    const baseItem = {
      baseCalories: 300,
      baseProteinG: 12,
      baseCarbsG: 42,
      baseFatG: 8,
      estimatedGrams: 180,
    };

    const baseQty = computeBaseQuantity('3捲', 1);
    expect(baseQty).toBe(3);

    const mult2 = computeMultiplierForPortionEdit('6捲', baseQty, 1);
    expect(mult2).toBe(2);

    const scaled2 = computeScaledItemValues({ ...baseItem, quantityMultiplier: mult2 });
    expect(scaled2).toEqual({
      calories: 600,
      proteinG: 24,
      carbsG: 84,
      fatG: 16,
      sugarG: null,
      sodiumMg: null,
      estimatedGrams: 360,
    });
    expect(
      computeMealTotals([{ ...baseItem, quantityMultiplier: mult2 }])
    ).toEqual({
      totalCalories: 600,
      totalProteinG: 24,
      totalCarbsG: 84,
      totalFatG: 16,
      totalSugarG: null,
      totalSodiumMg: null,
    });

    // Editing back "6捲" -> "3捲" yields exact 1.0 without float drift
    const mult1 = computeMultiplierForPortionEdit('3捲', baseQty, mult2);
    expect(mult1).toBe(1);
    expect(
      computeScaledItemValues({ ...baseItem, quantityMultiplier: mult1 })
    ).toEqual({
      calories: 300,
      proteinG: 12,
      carbsG: 42,
      fatG: 8,
      sugarG: null,
      sodiumMg: null,
      estimatedGrams: 180,
    });
  });

  it('recovers base quantity on re-opened saved item and scales edits to "9捲" and "3捲"', () => {
    const baseItem = {
      baseCalories: 300,
      baseProteinG: 10,
      baseCarbsG: 40,
      baseFatG: 9,
      estimatedGrams: 150,
    };
    const baseQty = computeBaseQuantity('6捲', 2);
    expect(baseQty).toBe(3);

    const mult9 = computeMultiplierForPortionEdit('9捲', baseQty, 2);
    expect(mult9).toBe(3);
    expect(computeScaledItemValues({ ...baseItem, quantityMultiplier: mult9 }).calories).toBe(900);

    const mult3 = computeMultiplierForPortionEdit('3捲', baseQty, mult9);
    expect(mult3).toBe(1);
    expect(computeScaledItemValues({ ...baseItem, quantityMultiplier: mult3 }).calories).toBe(300);
  });

  it('preserves multiplier and base anchor when user temporarily clears digits ("3捲" -> "捲" -> "6捲") or edits unit only ("3捲" -> "3條")', () => {
    const baseQty = computeBaseQuantity('3捲', 1);
    expect(baseQty).toBe(3);

    // Temporarily blank digit while typing
    const duringClear = computeMultiplierForPortionEdit('捲', baseQty, 1);
    expect(duringClear).toBe(1);

    // Typing "6捲" resumes scaling from preserved baseQty=3
    const afterTyping = computeMultiplierForPortionEdit('6捲', baseQty, duringClear);
    expect(afterTyping).toBe(2);

    // Unit-only edit "3捲" -> "3條" keeps multiplier at 1
    const unitChange = computeMultiplierForPortionEdit('3條', baseQty, 1);
    expect(unitChange).toBe(1);
  });

  it('updates both portionLabel and quantityMultiplier when applying 0.5x / 1x / 1.5x / 2x chips', () => {
    const baseQty = computeBaseQuantity('3捲', 1);
    expect(baseQty).toBe(3);

    expect(formatPortionForMultiplier('3捲', baseQty, 0.5)).toBe('1.5捲');
    expect(formatPortionForMultiplier('1.5捲', baseQty, 1)).toBe('3捲');
    expect(formatPortionForMultiplier('3捲', baseQty, 1.5)).toBe('4.5捲');
    expect(formatPortionForMultiplier('4.5捲', baseQty, 2)).toBe('6捲');

    // Non-numeric label stays intact
    expect(formatPortionForMultiplier('小份', null, 1.5)).toBe('小份');
    expect(formatPortionForMultiplier('捲', baseQty, 1.5)).toBe('捲');
  });

  it('steps portion quantity +1 / -1 with clean increments and 0.25 floor', () => {
    const baseQty = 3;

    const up = stepPortionQuantity('3捲', baseQty, 1, 1);
    expect(up).toEqual({ portionLabel: '4捲', quantityMultiplier: 1.3333 });

    const down2 = stepPortionQuantity('3捲', baseQty, 1, -1);
    expect(down2).toEqual({ portionLabel: '2捲', quantityMultiplier: 0.6667 });

    const down1 = stepPortionQuantity(down2.portionLabel, baseQty, down2.quantityMultiplier, -1);
    expect(down1).toEqual({ portionLabel: '1捲', quantityMultiplier: 0.3333 });

    const downHalf = stepPortionQuantity(down1.portionLabel, baseQty, down1.quantityMultiplier, -1);
    expect(downHalf).toEqual({ portionLabel: '0.5捲', quantityMultiplier: 0.1667 });

    const downQuarter = stepPortionQuantity(downHalf.portionLabel, baseQty, downHalf.quantityMultiplier, -1);
    expect(downQuarter).toEqual({ portionLabel: '0.25捲', quantityMultiplier: 0.0833 });

    // Stays at 0.25 floor
    const downFloor = stepPortionQuantity(downQuarter.portionLabel, baseQty, downQuarter.quantityMultiplier, -1);
    expect(downFloor).toEqual({ portionLabel: '0.25捲', quantityMultiplier: 0.0833 });

    // Preserves values already below 0.25 without increasing them when stepping down
    const downSmall = stepPortionQuantity('0.1捲', 1, 0.1, -1);
    expect(downSmall).toEqual({ portionLabel: '0.1捲', quantityMultiplier: 0.1 });

    // Stepping up from < 1 increments by 0.5
    const upFromHalf = stepPortionQuantity('0.5捲', baseQty, 0.1667, 1);
    expect(upFromHalf).toEqual({ portionLabel: '1捲', quantityMultiplier: 0.3333 });

    // Non-numeric label returns unchanged
    expect(stepPortionQuantity('小份', null, 1, 1)).toEqual({
      portionLabel: '小份',
      quantityMultiplier: 1,
    });
  });

  it('steps down below 1 and back up symmetrically (1 -> 0.5 -> 0.25 -> 0.5 -> 1)', () => {
    // Regression: down halved (1 -> 0.5 -> 0.25) but up added a flat 0.5,
    // so 0.25 stepped up to 0.75 instead of restoring 0.5 then 1.
    const baseItem = {
      baseCalories: 400,
      baseProteinG: 20,
      baseCarbsG: 50,
      baseFatG: 10,
      estimatedGrams: 200,
    };
    const baseQty = 1;

    let current = { portionLabel: '1 份', quantityMultiplier: 1 };
    const seen: Array<[string, number, number]> = [
      [
        current.portionLabel,
        current.quantityMultiplier,
        computeScaledItemValues({ ...baseItem, ...current }).calories,
      ],
    ];
    for (const delta of [-1, -1, 1, 1] as const) {
      current = stepPortionQuantity(
        current.portionLabel,
        baseQty,
        current.quantityMultiplier,
        delta
      );
      seen.push([
        current.portionLabel,
        current.quantityMultiplier,
        computeScaledItemValues({ ...baseItem, ...current }).calories,
      ]);
    }

    expect(seen).toEqual([
      ['1 份', 1, 400],
      ['0.5 份', 0.5, 200],
      ['0.25 份', 0.25, 100],
      ['0.5 份', 0.5, 200],
      ['1 份', 1, 400],
    ]);
    // Base values never mutated: scaled is always base x multiplier.
    expect(baseItem.baseCalories).toBe(400);

    // Count portions step by one piece and reverse exactly, and
    // off-ladder slider values snap to the neighbouring rung.
    const downFrom2 = stepPortionQuantity('2捲', 3, 0.6667, -1);
    expect(downFrom2).toEqual({
      portionLabel: '1捲',
      quantityMultiplier: 0.3333,
    });
    expect(
      stepPortionQuantity(
        downFrom2.portionLabel,
        3,
        downFrom2.quantityMultiplier,
        1
      )
    ).toEqual({ portionLabel: '2捲', quantityMultiplier: 0.6667 });
    expect(stepPortionQuantity('0.75 份', 1, 0.75, -1)).toEqual({
      portionLabel: '0.5 份',
      quantityMultiplier: 0.5,
    });
    expect(stepPortionQuantity('0.75 份', 1, 0.75, 1)).toEqual({
      portionLabel: '1 份',
      quantityMultiplier: 1,
    });
  });

  describe('extractPortionUnit & resolvePortionEdit', () => {
    it('extracts normalized lowercase trimmed units with or without digits', () => {
      expect(extractPortionUnit('3捲')).toBe('捲');
      expect(extractPortionUnit('1.5 碗')).toBe('碗');
      expect(extractPortionUnit('150 G')).toBe('g');
      expect(extractPortionUnit('小份')).toBe('小份');
      expect(extractPortionUnit('  ')).toBe('');
    });

    it('Case A: scales when unit matches anchor or is mass-equivalent (g <-> 克)', () => {
      expect(
        resolvePortionEdit({
          nextLabel: '6捲',
          baseQty: 3,
          anchorUnit: '捲',
          currentMultiplier: 1,
        })
      ).toEqual({
        quantityMultiplier: 2,
        baseQty: 3,
        anchorUnit: '捲',
      });

      expect(
        resolvePortionEdit({
          nextLabel: '0.5 碗',
          baseQty: 1,
          anchorUnit: '碗',
          currentMultiplier: 1,
        })
      ).toEqual({
        quantityMultiplier: 0.5,
        baseQty: 1,
        anchorUnit: '碗',
      });

      expect(
        resolvePortionEdit({
          nextLabel: '300克',
          baseQty: 150,
          anchorUnit: 'g',
          currentMultiplier: 1,
        })
      ).toEqual({
        quantityMultiplier: 2,
        baseQty: 150,
        anchorUnit: 'g',
      });

      // Strips trailing parenthetical annotations like "(100g)" or "（100g）"
      expect(
        resolvePortionEdit({
          nextLabel: '2 份',
          baseQty: 1,
          anchorUnit: extractPortionUnit('1 份 (100g)'),
          currentMultiplier: 1,
        })
      ).toEqual({
        quantityMultiplier: 2,
        baseQty: 1,
        anchorUnit: '份 (100g)',
      });

      expect(
        resolvePortionEdit({
          nextLabel: '2 份 (100g)',
          baseQty: 1,
          anchorUnit: extractPortionUnit('1 份 (100g)'),
          currentMultiplier: 1,
        })
      ).toEqual({
        quantityMultiplier: 2,
        baseQty: 1,
        anchorUnit: '份 (100g)',
      });

      expect(
        resolvePortionEdit({
          nextLabel: '2 份',
          baseQty: 1,
          anchorUnit: extractPortionUnit('1 份（100g）'),
          currentMultiplier: 1,
        })
      ).toEqual({
        quantityMultiplier: 2,
        baseQty: 1,
        anchorUnit: '份（100g）',
      });
    });

    it('Case B: pure numeric edit ("3捲" -> "6") scales and preserves anchorUnit', () => {
      const step1 = resolvePortionEdit({
        nextLabel: '6',
        baseQty: 3,
        anchorUnit: '捲',
        currentMultiplier: 1,
      });
      expect(step1).toEqual({
        quantityMultiplier: 2,
        baseQty: 3,
        anchorUnit: '捲',
      });

      const step2 = resolvePortionEdit({
        nextLabel: '6捲',
        baseQty: step1.baseQty,
        anchorUnit: step1.anchorUnit,
        currentMultiplier: step1.quantityMultiplier,
      });
      expect(step2).toEqual({
        quantityMultiplier: 2,
        baseQty: 3,
        anchorUnit: '捲',
      });
    });

    it('Case C: switches from count unit to mass/volume unit using estimatedGrams without exploding calories', () => {
      // "1 份" (estimatedGrams: 150) -> "300g" => 2x (NOT 300x)
      expect(
        resolvePortionEdit({
          nextLabel: '300g',
          baseQty: 1,
          anchorUnit: '份',
          currentMultiplier: 1,
          estimatedGrams: 150,
        })
      ).toEqual({
        quantityMultiplier: 2,
        baseQty: 150,
        anchorUnit: 'g',
      });

      // "1 份" (estimatedGrams: 100) -> "7.05oz" => ~2x
      const ozRes = resolvePortionEdit({
        nextLabel: '7.05oz',
        baseQty: 1,
        anchorUnit: '份',
        currentMultiplier: 1,
        estimatedGrams: 100,
      });
      expect(ozRes.quantityMultiplier).toBeCloseTo(2, 2);
      expect(ozRes.anchorUnit).toBe('oz');
      expect(ozRes.baseQty).toBeCloseTo(7.05 / ozRes.quantityMultiplier, 5);

      // "1 份" (estimatedGrams: null) -> "300g" => 1x re-anchored safely
      expect(
        resolvePortionEdit({
          nextLabel: '300g',
          baseQty: 1,
          anchorUnit: '份',
          currentMultiplier: 1,
          estimatedGrams: null,
        })
      ).toEqual({
        quantityMultiplier: 1,
        baseQty: 300,
        anchorUnit: 'g',
      });
    });

    it('Case D: switches to a different non-mass unit ("1 serving" -> "3捲") by re-anchoring without exploding calories, then scales "6捲" -> 2x', () => {
      const reanchored = resolvePortionEdit({
        nextLabel: '3捲',
        baseQty: 1,
        anchorUnit: 'serving',
        currentMultiplier: 1,
      });
      expect(reanchored).toEqual({
        quantityMultiplier: 1,
        baseQty: 3,
        anchorUnit: '捲',
      });

      const scaled = resolvePortionEdit({
        nextLabel: '6捲',
        baseQty: reanchored.baseQty,
        anchorUnit: reanchored.anchorUnit,
        currentMultiplier: reanchored.quantityMultiplier,
      });
      expect(scaled).toEqual({
        quantityMultiplier: 2,
        baseQty: 3,
        anchorUnit: '捲',
      });
    });

    it('Case E: preserves state when digits are cleared ("" / "捲"), then scales "6捲" -> 2x', () => {
      const blank = resolvePortionEdit({
        nextLabel: '',
        baseQty: 3,
        anchorUnit: '捲',
        currentMultiplier: 1,
      });
      expect(blank).toEqual({
        quantityMultiplier: 1,
        baseQty: 3,
        anchorUnit: '捲',
      });

      const unitOnly = resolvePortionEdit({
        nextLabel: '捲',
        baseQty: blank.baseQty,
        anchorUnit: blank.anchorUnit,
        currentMultiplier: blank.quantityMultiplier,
      });
      expect(unitOnly).toEqual({
        quantityMultiplier: 1,
        baseQty: 3,
        anchorUnit: '捲',
      });

      const typed = resolvePortionEdit({
        nextLabel: '6捲',
        baseQty: unitOnly.baseQty,
        anchorUnit: unitOnly.anchorUnit,
        currentMultiplier: unitOnly.quantityMultiplier,
      });
      expect(typed).toEqual({
        quantityMultiplier: 2,
        baseQty: 3,
        anchorUnit: '捲',
      });
    });
  });

  describe('numeric-only portion editing helpers', () => {
    it('splitPortionParts extracts prefix, qty, suffix, unitDisplay, and hasEmbeddedNumber', () => {
      expect(splitPortionParts('3捲')).toEqual({
        prefix: '',
        qty: 3,
        suffix: '捲',
        unitDisplay: '捲',
        hasEmbeddedNumber: true,
      });
      expect(splitPortionParts('1 碗')).toEqual({
        prefix: '',
        qty: 1,
        suffix: ' 碗',
        unitDisplay: '碗',
        hasEmbeddedNumber: true,
      });
      expect(splitPortionParts('約 2 顆')).toEqual({
        prefix: '約 ',
        qty: 2,
        suffix: ' 顆',
        unitDisplay: '顆',
        hasEmbeddedNumber: true,
      });
      expect(splitPortionParts('1 份 (100g)')).toEqual({
        prefix: '',
        qty: 1,
        suffix: ' 份 (100g)',
        unitDisplay: '份 (100g)',
        hasEmbeddedNumber: true,
      });
      expect(splitPortionParts('150g')).toEqual({
        prefix: '',
        qty: 150,
        suffix: 'g',
        unitDisplay: 'g',
        hasEmbeddedNumber: true,
      });
      expect(splitPortionParts('小份')).toEqual({
        prefix: '',
        qty: 1,
        suffix: ' 小份',
        unitDisplay: '小份',
        hasEmbeddedNumber: false,
      });
      expect(splitPortionParts('小份', 1.5)).toEqual({
        prefix: '',
        qty: 1.5,
        suffix: ' 小份',
        unitDisplay: '小份',
        hasEmbeddedNumber: false,
      });
      expect(splitPortionParts('')).toEqual({
        prefix: '',
        qty: 1,
        suffix: '',
        unitDisplay: '',
        hasEmbeddedNumber: false,
      });
    });

    it('sanitizePortionNumberInput keeps digits and at most one decimal point', () => {
      expect(sanitizePortionNumberInput('12.3.4abc')).toBe('12.34');
      expect(sanitizePortionNumberInput('-5捲')).toBe('5');
      expect(sanitizePortionNumberInput('.')).toBe('.');
      expect(sanitizePortionNumberInput('1.')).toBe('1.');
      expect(sanitizePortionNumberInput('0.5')).toBe('0.5');
      expect(sanitizePortionNumberInput('')).toBe('');
    });

    it('parsePositivePortionNumber rejects empty/dot/non-positive and parses valid numbers', () => {
      expect(parsePositivePortionNumber('')).toBeNull();
      expect(parsePositivePortionNumber('.')).toBeNull();
      expect(parsePositivePortionNumber('0.')).toBeNull();
      expect(parsePositivePortionNumber('0')).toBeNull();
      expect(parsePositivePortionNumber('0.00')).toBeNull();
      expect(parsePositivePortionNumber('1.')).toBe(1);
      expect(parsePositivePortionNumber('0.5')).toBe(0.5);
      expect(parsePositivePortionNumber('6')).toBe(6);
    });

    it('supports unit-less fallback "小份" -> 2 -> "2 小份" with 2x scaling', () => {
      const parts = splitPortionParts('小份', 1);
      expect(parts).toEqual({
        prefix: '',
        qty: 1,
        suffix: ' 小份',
        unitDisplay: '小份',
        hasEmbeddedNumber: false,
      });

      const nextLabel = buildPortionLabelFromNumeric(
        parts.prefix,
        '2',
        parts.suffix
      );
      expect(nextLabel).toBe('2 小份');
      expect(computeMultiplierForPortionEdit(nextLabel, parts.qty, 1)).toBe(2);
    });
  });
});
