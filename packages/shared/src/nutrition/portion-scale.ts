import { OZ_TO_G } from './units.js';

export interface ParsedPortionQuantity {
  prefix: string;
  value: number;
  suffix: string;
}

const PORTION_NUMBER_REGEX = /(\d+(?:\.\d+)?)/;

const MASS_VOLUME_UNITS = new Set(['g', 'ml', 'oz']);

function normalizeUnit(unit: string): string {
  const trimmed = unit
    .replace(/\s*(?:\([^)]*\)|（[^）]*）)\s*$/, '')
    .trim()
    .toLowerCase();
  if (trimmed === 'g' || trimmed === '克') {
    return 'g';
  }
  if (trimmed === 'ml' || trimmed === '毫升') {
    return 'ml';
  }
  if (trimmed === 'oz') {
    return 'oz';
  }
  return trimmed;
}

function clampMultiplier(raw: number): number {
  const rounded = Math.round(raw * 10000) / 10000;
  return Math.min(100, Math.max(0.01, rounded));
}

export function extractPortionUnit(label: string): string {
  const parsed = parsePortionQuantity(label);
  if (parsed) {
    return parsed.suffix.trim().toLowerCase();
  }
  return label.trim().toLowerCase();
}

export function parsePortionQuantity(label: string): ParsedPortionQuantity | null {
  if (!label) {
    return null;
  }
  const match = PORTION_NUMBER_REGEX.exec(label);
  if (!match || match.index === undefined) {
    return null;
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  const prefix = label.slice(0, match.index);
  const suffix = label.slice(match.index + match[1].length);
  return { prefix, value, suffix };
}

export function computeBaseQuantity(
  portionLabel: string,
  quantityMultiplier: number
): number | null {
  if (!Number.isFinite(quantityMultiplier) || quantityMultiplier <= 0) {
    return null;
  }
  const parsed = parsePortionQuantity(portionLabel);
  if (!parsed) {
    return null;
  }
  return parsed.value / quantityMultiplier;
}

export function computeMultiplierForPortionEdit(
  nextLabel: string,
  baseQty: number | null,
  fallbackMultiplier: number
): number {
  const parsed = parsePortionQuantity(nextLabel);
  if (!parsed || baseQty === null || !Number.isFinite(baseQty) || baseQty <= 0) {
    return fallbackMultiplier;
  }
  const raw = parsed.value / baseQty;
  const rounded = Math.round(raw * 10000) / 10000;
  return Math.min(100, Math.max(0.01, rounded));
}

export function formatQuantityNumber(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return rounded === 0 ? '0' : String(rounded);
}

export function formatPortionForMultiplier(
  currentLabel: string,
  baseQty: number | null,
  nextMultiplier: number
): string {
  if (
    baseQty === null ||
    !Number.isFinite(baseQty) ||
    baseQty <= 0 ||
    !Number.isFinite(nextMultiplier) ||
    nextMultiplier <= 0
  ) {
    return currentLabel;
  }
  const parsed = parsePortionQuantity(currentLabel);
  if (!parsed) {
    return currentLabel;
  }
  return `${parsed.prefix}${formatQuantityNumber(baseQty * nextMultiplier)}${parsed.suffix}`;
}

export function stepPortionQuantity(
  currentLabel: string,
  baseQty: number | null,
  currentMultiplier: number,
  delta: -1 | 1
): { portionLabel: string; quantityMultiplier: number } {
  const parsed = parsePortionQuantity(currentLabel);
  if (!parsed) {
    return {
      portionLabel: currentLabel,
      quantityMultiplier: currentMultiplier,
    };
  }

  const effectiveBase =
    baseQty !== null && Number.isFinite(baseQty) && baseQty > 0
      ? baseQty
      : parsed.value /
        (Number.isFinite(currentMultiplier) && currentMultiplier > 0
          ? currentMultiplier
          : 1);

  // Step along one reversible ladder (… 0.25, 0.5, 1, 2, 3, 4 …) so
  // + and − are exact inverses: 1 → 0.5 → 0.25 → 0.5 → 1, and count
  // portions still step by one piece (3捲 → 2捲 → 1捲 → 0.5捲).
  // The old rules halved below 1 on the way down but added a flat 0.5
  // on the way up, so 0.25 stepped up to 0.75 instead of back to 0.5.
  // Off-ladder values (e.g. from the slider) snap to the next rung.
  let nextQty: number;
  if (delta === 1) {
    if (parsed.value < 0.25) {
      nextQty = 0.25;
    } else if (parsed.value < 0.5) {
      nextQty = 0.5;
    } else if (parsed.value < 1) {
      nextQty = 1;
    } else {
      nextQty = Math.floor(parsed.value) + 1;
    }
  } else {
    if (parsed.value <= 0.25) {
      // Floor: preserve values already at/below 0.25.
      nextQty = parsed.value;
    } else if (parsed.value <= 0.5) {
      nextQty = 0.25;
    } else if (parsed.value <= 1) {
      nextQty = 0.5;
    } else {
      nextQty = Math.ceil(parsed.value) - 1;
    }
  }

  nextQty = Math.round(nextQty * 100) / 100;
  const portionLabel = `${parsed.prefix}${formatQuantityNumber(nextQty)}${parsed.suffix}`;
  const quantityMultiplier = Math.min(
    100,
    Math.max(0.01, Math.round((nextQty / effectiveBase) * 10000) / 10000)
  );

  return { portionLabel, quantityMultiplier };
}

export interface ResolvePortionEditParams {
  nextLabel: string;
  baseQty: number | null;
  anchorUnit: string | null;
  currentMultiplier: number;
  estimatedGrams?: number | null;
}

export interface ResolvePortionEditResult {
  quantityMultiplier: number;
  baseQty: number | null;
  anchorUnit: string | null;
}

export function resolvePortionEdit(
  params: ResolvePortionEditParams
): ResolvePortionEditResult {
  const {
    nextLabel,
    baseQty,
    anchorUnit,
    currentMultiplier,
    estimatedGrams,
  } = params;

  const parsed = parsePortionQuantity(nextLabel);
  // Case E: no positive number (e.g. "捲" or "")
  if (!parsed) {
    return {
      quantityMultiplier: currentMultiplier,
      baseQty,
      anchorUnit,
    };
  }

  const safeCurrentMult =
    Number.isFinite(currentMultiplier) && currentMultiplier > 0
      ? currentMultiplier
      : 1;
  const newUnit = parsed.suffix.trim().toLowerCase();
  const canonicalNew = normalizeUnit(newUnit);
  const canonicalAnchor =
    anchorUnit !== null ? normalizeUnit(anchorUnit) : null;

  const hasValidBase =
    baseQty !== null && Number.isFinite(baseQty) && baseQty > 0;

  // First-time anchor
  if (!hasValidBase) {
    if (
      canonicalAnchor === null ||
      canonicalAnchor === '' ||
      canonicalAnchor === canonicalNew ||
      newUnit === ''
    ) {
      return {
        quantityMultiplier: safeCurrentMult,
        baseQty: parsed.value / safeCurrentMult,
        anchorUnit: newUnit,
      };
    }
  } else {
    // Case A (same unit) or Case B (pure numeric input)
    if (canonicalNew === canonicalAnchor || newUnit === '') {
      return {
        quantityMultiplier: clampMultiplier(parsed.value / baseQty),
        baseQty,
        anchorUnit,
      };
    }
  }

  // Case C: switched to a mass/volume unit with valid estimatedGrams
  if (
    MASS_VOLUME_UNITS.has(canonicalNew) &&
    estimatedGrams !== null &&
    estimatedGrams !== undefined &&
    Number.isFinite(estimatedGrams) &&
    estimatedGrams > 0
  ) {
    const grams =
      canonicalNew === 'oz' ? parsed.value * OZ_TO_G : parsed.value;
    const nextMult = clampMultiplier(grams / estimatedGrams);
    return {
      quantityMultiplier: nextMult,
      baseQty: parsed.value / nextMult,
      anchorUnit: newUnit,
    };
  }

  // Case D: switched to a different non-mass unit (or mass unit without valid estimatedGrams)
  return {
    quantityMultiplier: safeCurrentMult,
    baseQty: parsed.value / safeCurrentMult,
    anchorUnit: newUnit,
  };
}

export interface PortionParts {
  prefix: string;
  qty: number;
  suffix: string;
  unitDisplay: string;
  hasEmbeddedNumber: boolean;
}

export function splitPortionParts(
  label: string,
  quantityMultiplier = 1
): PortionParts {
  const parsed = parsePortionQuantity(label);
  if (parsed) {
    return {
      prefix: parsed.prefix,
      qty: parsed.value,
      suffix: parsed.suffix,
      unitDisplay: parsed.suffix.trim(),
      hasEmbeddedNumber: true,
    };
  }

  const safeMult =
    Number.isFinite(quantityMultiplier) && quantityMultiplier > 0
      ? quantityMultiplier
      : 1;
  const trimmed = label.trim();

  return {
    prefix: '',
    qty: safeMult,
    suffix: trimmed.length > 0 ? ` ${trimmed}` : '',
    unitDisplay: trimmed,
    hasEmbeddedNumber: false,
  };
}

export function sanitizePortionNumberInput(raw: string): string {
  const stripped = raw.replace(/[^0-9.]/g, '');
  const firstDot = stripped.indexOf('.');
  if (firstDot === -1) {
    return stripped;
  }
  return (
    stripped.slice(0, firstDot + 1) +
    stripped.slice(firstDot + 1).replace(/\./g, '')
  );
}

export function parsePositivePortionNumber(cleanText: string): number | null {
  const trimmed = cleanText.trim();
  if (trimmed === '' || trimmed === '.') {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) {
    return null;
  }
  return num;
}

export function buildPortionLabelFromNumeric(
  prefix: string,
  numericText: string,
  suffix: string
): string {
  return `${prefix}${numericText}${suffix}`;
}
