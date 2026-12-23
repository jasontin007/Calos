import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  Minus,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react-native';
import {
  buildPortionLabelFromNumeric,
  computeScaledItemValues,
  formatFoodMass,
  formatPortionForMultiplier,
  formatQuantityNumber,
  gToOz,
  ozToG,
  parsePositivePortionNumber,
  round1,
  sanitizePortionNumberInput,
  splitPortionParts,
  stepPortionQuantity,
  type MealItemDraft,
  type UnitSystem,
} from '@calos/shared';
import { hapticLight, hapticSelection } from '../services/haptics';
import { useTheme } from '../theme/ThemeProvider';
import {
  BENTO_SPRING,
  BENTO_SPRING_SNAPPY,
  RADII,
  SPACING,
  tabularNums,
} from '../theme/tokens';
import { GlassCard } from './GlassCard';

export interface FoodItemRowProps {
  item: MealItemDraft;
  unitSystem: UnitSystem;
  onChange: (updated: MealItemDraft) => void;
  onDelete: () => void;
  canDelete?: boolean;
  /** 'compact' renders a one-line summary row that expands to edit controls.
   *  Defaults to the original card layout (used by the review screen). */
  variant?: 'card' | 'compact';
  /** Controlled expansion for compact variant; falls back to internal state. */
  expanded?: boolean;
  onToggleExpand?: () => void;
}

const MULTIPLIERS = [0.5, 1, 1.5] as const;
type NumericField = 'grams' | 'calories' | 'protein' | 'carbs' | 'fat';

function getSafeMultiplier(mult: number): number {
  return Number.isFinite(mult) && mult > 0 ? mult : 1;
}

export function FoodItemRow({
  item,
  unitSystem,
  onChange,
  onDelete,
  canDelete = true,
  variant = 'card',
  expanded: expandedProp,
  onToggleExpand,
}: FoodItemRowProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [expandedInternal, setExpandedInternal] = useState(false);
  const expanded = expandedProp ?? expandedInternal;
  const toggleExpanded = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setExpandedInternal((prev) => !prev);
    }
  };
  const [nameFocused, setNameFocused] = useState(false);
  const [portionFocused, setPortionFocused] = useState(false);

  const expandProgress = useSharedValue(0);
  const kcalPopScale = useSharedValue(1);
  const didMountCalorieRef = useRef(false);

  const initialParts = splitPortionParts(
    item.portionLabel,
    item.quantityMultiplier
  );
  const initialMult = getSafeMultiplier(item.quantityMultiplier);
  const initialQtyStr = formatQuantityNumber(initialParts.qty);
  const initialValidLabel =
    item.portionLabel.trim().length > 0
      ? item.portionLabel
      : buildPortionLabelFromNumeric(
          initialParts.prefix,
          initialQtyStr,
          initialParts.suffix
        );

  const prefixRef = useRef<string>(initialParts.prefix);
  const suffixRef = useRef<string>(initialParts.suffix);
  const [unitDisplay, setUnitDisplay] = useState<string>(
    initialParts.unitDisplay
  );
  const baseQtyRef = useRef<number>(initialParts.qty / initialMult);
  const lastValidQtyRef = useRef<number>(initialParts.qty);
  const lastValidMultiplierRef = useRef<number>(initialMult);
  const lastValidPortionRef = useRef<string>(initialValidLabel);

  const [qtyText, setQtyText] = useState<string>(initialQtyStr);
  const qtyTextRef = useRef<string>(initialQtyStr);
  const isQtyFocusedRef = useRef<boolean>(false);

  const lastItemIdRef = useRef<string | undefined>(item.id);
  const lastEmittedPortionRef = useRef<string>(item.portionLabel);
  const lastEmittedMultiplierRef = useRef<number>(item.quantityMultiplier);

  useEffect(() => {
    if (
      item.id !== lastItemIdRef.current ||
      item.portionLabel !== lastEmittedPortionRef.current ||
      item.quantityMultiplier !== lastEmittedMultiplierRef.current
    ) {
      lastItemIdRef.current = item.id;
      lastEmittedPortionRef.current = item.portionLabel;
      lastEmittedMultiplierRef.current = item.quantityMultiplier;

      const parts = splitPortionParts(item.portionLabel, item.quantityMultiplier);
      const safeMult = getSafeMultiplier(item.quantityMultiplier);
      prefixRef.current = parts.prefix;
      suffixRef.current = parts.suffix;
      setUnitDisplay(parts.unitDisplay);
      baseQtyRef.current = parts.qty / safeMult;
      lastValidQtyRef.current = parts.qty;
      lastValidMultiplierRef.current = safeMult;
      if (item.portionLabel.trim().length > 0) {
        lastValidPortionRef.current = item.portionLabel;
      }
      if (!isQtyFocusedRef.current) {
        const formatted = formatQuantityNumber(parts.qty);
        qtyTextRef.current = formatted;
        setQtyText(formatted);
      }
    }
  }, [item.id, item.portionLabel, item.quantityMultiplier]);

  const scaled = computeScaledItemValues(item);
  const roundedScaledKcal = Math.round(scaled.calories);

  useEffect(() => {
    if (reducedMotion) {
      expandProgress.value = expanded ? 1 : 0;
    } else {
      expandProgress.value = withSpring(expanded ? 1 : 0, BENTO_SPRING_SNAPPY);
    }
  }, [expanded, reducedMotion, expandProgress]);

  useEffect(() => {
    if (!didMountCalorieRef.current) {
      didMountCalorieRef.current = true;
      return;
    }
    if (!reducedMotion) {
      kcalPopScale.value = withSequence(
        withSpring(1.1, BENTO_SPRING_SNAPPY),
        withSpring(1, BENTO_SPRING)
      );
    }
  }, [roundedScaledKcal, reducedMotion, kcalPopScale]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${interpolate(expandProgress.value, [0, 1], [0, 180])}deg` },
    ],
  }));

  const kcalPopStyle = useAnimatedStyle(() => ({
    transform: [{ scale: kcalPopScale.value }],
  }));

  const focusedNumFieldRef = useRef<NumericField | null>(null);

  const [gramsText, setGramsText] = useState('');
  const [calText, setCalText] = useState('');
  const [proteinText, setProteinText] = useState('');
  const [carbsText, setCarbsText] = useState('');
  const [fatText, setFatText] = useState('');

  useEffect(() => {
    const focused = focusedNumFieldRef.current;
    if (focused !== 'grams') {
      const massDisplay =
        item.estimatedGrams !== null && item.estimatedGrams !== undefined
          ? unitSystem === 'imperial'
            ? String(round1(gToOz(item.estimatedGrams)))
            : String(round1(item.estimatedGrams))
          : '';
      setGramsText(massDisplay);
    }
    if (focused !== 'calories') {
      setCalText(String(round1(item.baseCalories)));
    }
    if (focused !== 'protein') {
      setProteinText(String(round1(item.baseProteinG)));
    }
    if (focused !== 'carbs') {
      setCarbsText(String(round1(item.baseCarbsG)));
    }
    if (focused !== 'fat') {
      setFatText(String(round1(item.baseFatG)));
    }
  }, [
    item.estimatedGrams,
    item.baseCalories,
    item.baseProteinG,
    item.baseCarbsG,
    item.baseFatG,
    unitSystem,
  ]);

  const handleQtyChange = (raw: string) => {
    const clean = sanitizePortionNumberInput(raw);
    qtyTextRef.current = clean;
    setQtyText(clean);

    const num = parsePositivePortionNumber(clean);
    if (num !== null) {
      const baseQty = baseQtyRef.current > 0 ? baseQtyRef.current : 1;
      const nextMult = Math.min(
        100,
        Math.max(0.01, Math.round((num / baseQty) * 10000) / 10000)
      );
      const nextLabel = buildPortionLabelFromNumeric(
        prefixRef.current,
        clean,
        suffixRef.current
      );
      lastValidQtyRef.current = num;
      lastValidMultiplierRef.current = nextMult;
      lastValidPortionRef.current = nextLabel;
      lastEmittedPortionRef.current = nextLabel;
      lastEmittedMultiplierRef.current = nextMult;
      onChange({
        ...item,
        portionLabel: nextLabel,
        quantityMultiplier: nextMult,
      });
    } else {
      lastEmittedPortionRef.current = '';
      lastEmittedMultiplierRef.current = item.quantityMultiplier;
      onChange({
        ...item,
        portionLabel: '',
      });
    }
  };

  const handleQtyBlur = () => {
    isQtyFocusedRef.current = false;
    setPortionFocused(false);

    const num = parsePositivePortionNumber(qtyTextRef.current);
    if (num === null) {
      const restoredQty = formatQuantityNumber(lastValidQtyRef.current);
      qtyTextRef.current = restoredQty;
      setQtyText(restoredQty);
      lastEmittedPortionRef.current = lastValidPortionRef.current;
      lastEmittedMultiplierRef.current = lastValidMultiplierRef.current;
      onChange({
        ...item,
        portionLabel: lastValidPortionRef.current,
        quantityMultiplier: lastValidMultiplierRef.current,
      });
      return;
    }

    const normalized = formatQuantityNumber(num);
    if (normalized !== qtyTextRef.current) {
      qtyTextRef.current = normalized;
      setQtyText(normalized);
      const nextLabel = buildPortionLabelFromNumeric(
        prefixRef.current,
        normalized,
        suffixRef.current
      );
      lastValidPortionRef.current = nextLabel;
      lastEmittedPortionRef.current = nextLabel;
      lastEmittedMultiplierRef.current = item.quantityMultiplier;
      onChange({
        ...item,
        portionLabel: nextLabel,
      });
    }
  };

  const getEffectiveNumericSourceLabel = (): string => {
    const activeNum = parsePositivePortionNumber(qtyTextRef.current);
    const qtyForLabel =
      activeNum !== null ? activeNum : lastValidQtyRef.current;
    return buildPortionLabelFromNumeric(
      prefixRef.current,
      formatQuantityNumber(qtyForLabel),
      suffixRef.current
    );
  };

  const handleSelectMultiplier = (mult: number) => {
    hapticSelection();
    // Strictly update portionLabel & quantityMultiplier without ever mutating base_* fields
    const sourceLabel = getEffectiveNumericSourceLabel();
    const nextLabel = formatPortionForMultiplier(
      sourceLabel,
      baseQtyRef.current,
      mult
    );
    const nextParts = splitPortionParts(nextLabel, mult);
    const nextQtyStr = formatQuantityNumber(nextParts.qty);

    qtyTextRef.current = nextQtyStr;
    setQtyText(nextQtyStr);
    lastValidQtyRef.current = nextParts.qty;
    lastValidMultiplierRef.current = mult;
    lastValidPortionRef.current = nextLabel;
    lastEmittedPortionRef.current = nextLabel;
    lastEmittedMultiplierRef.current = mult;

    onChange({
      ...item,
      portionLabel: nextLabel,
      quantityMultiplier: mult,
    });
  };

  const handleStepPortion = (delta: -1 | 1) => {
    hapticLight();
    const sourceLabel = getEffectiveNumericSourceLabel();
    const currentMult =
      parsePositivePortionNumber(qtyTextRef.current) !== null
        ? getSafeMultiplier(item.quantityMultiplier)
        : lastValidMultiplierRef.current;

    const next = stepPortionQuantity(
      sourceLabel,
      baseQtyRef.current,
      currentMult,
      delta
    );
    const nextParts = splitPortionParts(
      next.portionLabel,
      next.quantityMultiplier
    );
    const nextQtyStr = formatQuantityNumber(nextParts.qty);

    qtyTextRef.current = nextQtyStr;
    setQtyText(nextQtyStr);
    lastValidQtyRef.current = nextParts.qty;
    lastValidMultiplierRef.current = next.quantityMultiplier;
    lastValidPortionRef.current = next.portionLabel;
    lastEmittedPortionRef.current = next.portionLabel;
    lastEmittedMultiplierRef.current = next.quantityMultiplier;

    onChange({
      ...item,
      portionLabel: next.portionLabel,
      quantityMultiplier: next.quantityMultiplier,
    });
  };

  const restoreNumericText = (field: NumericField) => {
    switch (field) {
      case 'grams':
        setGramsText(
          item.estimatedGrams !== null && item.estimatedGrams !== undefined
            ? unitSystem === 'imperial'
              ? String(round1(gToOz(item.estimatedGrams)))
              : String(round1(item.estimatedGrams))
            : ''
        );
        break;
      case 'calories':
        setCalText(String(round1(item.baseCalories)));
        break;
      case 'protein':
        setProteinText(String(round1(item.baseProteinG)));
        break;
      case 'carbs':
        setCarbsText(String(round1(item.baseCarbsG)));
        break;
      case 'fat':
        setFatText(String(round1(item.baseFatG)));
        break;
    }
  };

  const handleNumericBlur = (field: NumericField, raw: string) => {
    focusedNumFieldRef.current = null;
    const trimmed = raw.trim();
    if (field === 'grams' && trimmed.length === 0) {
      setGramsText('');
      onChange({ ...item, estimatedGrams: null });
      return;
    }

    const parsed = Number.parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      restoreNumericText(field);
      return;
    }

    const safeVal = round1(parsed);
    switch (field) {
      case 'grams': {
        setGramsText(String(safeVal));
        const gramsVal =
          unitSystem === 'imperial' ? round1(ozToG(safeVal)) : safeVal;
        onChange({ ...item, estimatedGrams: gramsVal });
        break;
      }
      case 'calories':
        setCalText(String(safeVal));
        onChange({ ...item, baseCalories: safeVal });
        break;
      case 'protein':
        setProteinText(String(safeVal));
        onChange({ ...item, baseProteinG: safeVal });
        break;
      case 'carbs':
        setCarbsText(String(safeVal));
        onChange({ ...item, baseCarbsG: safeVal });
        break;
      case 'fat':
        setFatText(String(safeVal));
        onChange({ ...item, baseFatG: safeVal });
        break;
    }
  };

  const massLabel =
    scaled.estimatedGrams !== null
      ? formatFoodMass(scaled.estimatedGrams, unitSystem)
      : null;

  const isPortionInvalid =
    parsePositivePortionNumber(qtyText) === null ||
    item.portionLabel.trim().length === 0;

  const isPresetMultiplier = MULTIPLIERS.some(
    (m) => Math.abs(item.quantityMultiplier - m) < 0.01
  );

  const prefixText = prefixRef.current.trim();

  const numericEditGrid = (

    <View
      style={[
        styles.editGrid,
        { borderTopColor: colors.glassBorder },
      ]}
    >
      {Math.abs(item.quantityMultiplier - 1) >= 0.01 && (
        <Text style={[styles.baseUnitHint, { color: colors.textSecondary }]}>
          {t('review.baseUnitHint')}
        </Text>
      )}
      <View style={styles.gridRow}>
        <View style={styles.fieldCol}>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
            {t('review.calories')}
          </Text>
          <TextInput
            value={calText}
            onFocus={() => {
              focusedNumFieldRef.current = 'calories';
            }}
            onChangeText={(txt) => {
              setCalText(txt);
              const num = Number.parseFloat(txt);
              if (Number.isFinite(num) && num >= 0) {
                onChange({ ...item, baseCalories: round1(num) });
              }
            }}
            onBlur={() => handleNumericBlur('calories', calText)}
            keyboardType="decimal-pad"
            style={[
              styles.numInput,
              tabularNums(),
              {
                backgroundColor: colors.glassInner,
                color: colors.textPrimary,
                borderColor: colors.glassBorder,
              },
            ]}
          />
        </View>

        <View style={styles.fieldCol}>
          <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
            {unitSystem === 'imperial'
              ? `${t('review.grams')} (${t('common.oz')})`
              : `${t('review.grams')} (${t('common.grams')})`}
          </Text>
          <TextInput
            value={gramsText}
            onFocus={() => {
              focusedNumFieldRef.current = 'grams';
            }}
            onChangeText={(txt) => {
              setGramsText(txt);
              if (txt.trim() === '') {
                onChange({ ...item, estimatedGrams: null });
                return;
              }
              const num = Number.parseFloat(txt);
              if (Number.isFinite(num) && num >= 0) {
                const gramsVal =
                  unitSystem === 'imperial' ? round1(ozToG(num)) : round1(num);
                onChange({ ...item, estimatedGrams: gramsVal });
              }
            }}
            onBlur={() => handleNumericBlur('grams', gramsText)}
            keyboardType="decimal-pad"
            placeholder="-"
            placeholderTextColor={colors.textSecondary}
            style={[
              styles.numInput,
              tabularNums(),
              {
                backgroundColor: colors.glassInner,
                color: colors.textPrimary,
                borderColor: colors.glassBorder,
              },
            ]}
          />
        </View>
      </View>

      <View style={styles.gridRow}>
        <View style={styles.fieldCol}>
          <Text style={[styles.fieldLabel, { color: colors.macroProtein }]}>
            {t('review.protein')}
          </Text>
          <TextInput
            value={proteinText}
            onFocus={() => {
              focusedNumFieldRef.current = 'protein';
            }}
            onChangeText={(txt) => {
              setProteinText(txt);
              const num = Number.parseFloat(txt);
              if (Number.isFinite(num) && num >= 0) {
                onChange({ ...item, baseProteinG: round1(num) });
              }
            }}
            onBlur={() => handleNumericBlur('protein', proteinText)}
            keyboardType="decimal-pad"
            style={[
              styles.numInput,
              tabularNums(),
              {
                backgroundColor: colors.glassInner,
                color: colors.textPrimary,
                borderColor: colors.glassBorder,
              },
            ]}
          />
        </View>

        <View style={styles.fieldCol}>
          <Text style={[styles.fieldLabel, { color: colors.macroCarbs }]}>
            {t('review.carbs')}
          </Text>
          <TextInput
            value={carbsText}
            onFocus={() => {
              focusedNumFieldRef.current = 'carbs';
            }}
            onChangeText={(txt) => {
              setCarbsText(txt);
              const num = Number.parseFloat(txt);
              if (Number.isFinite(num) && num >= 0) {
                onChange({ ...item, baseCarbsG: round1(num) });
              }
            }}
            onBlur={() => handleNumericBlur('carbs', carbsText)}
            keyboardType="decimal-pad"
            style={[
              styles.numInput,
              tabularNums(),
              {
                backgroundColor: colors.glassInner,
                color: colors.textPrimary,
                borderColor: colors.glassBorder,
              },
            ]}
          />
        </View>

        <View style={styles.fieldCol}>
          <Text style={[styles.fieldLabel, { color: colors.macroFat }]}>
            {t('review.fat')}
          </Text>
          <TextInput
            value={fatText}
            onFocus={() => {
              focusedNumFieldRef.current = 'fat';
            }}
            onChangeText={(txt) => {
              setFatText(txt);
              const num = Number.parseFloat(txt);
              if (Number.isFinite(num) && num >= 0) {
                onChange({ ...item, baseFatG: round1(num) });
              }
            }}
            onBlur={() => handleNumericBlur('fat', fatText)}
            keyboardType="decimal-pad"
            style={[
              styles.numInput,
              tabularNums(),
              {
                backgroundColor: colors.glassInner,
                color: colors.textPrimary,
                borderColor: colors.glassBorder,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );

  if (variant === 'compact') {
    const subParts = [
      item.portionLabel.trim(),
      massLabel,
      `${t('common.proteinShort')} ${scaled.proteinG}g ${t('common.carbsShort')} ${scaled.carbsG}g ${t('common.fatShort')} ${scaled.fatG}g`,
      scaled.sugarG !== null ? `${t('common.sugar')} ${scaled.sugarG}g` : null,
      scaled.sodiumMg !== null
        ? `${t('common.sodium')} ${scaled.sodiumMg}mg`
        : null,
    ].filter((part): part is string => Boolean(part && part.length > 0));
    return (
      <View>
        <Pressable
          onPress={() => {
            hapticSelection();
            toggleExpanded();
          }}
          accessibilityRole="button"
          accessibilityLabel={item.name}
          style={({ pressed }) => [
            styles.compactRow,
            { opacity: pressed ? 0.75 : 1 },
          ]}
        >
          <View style={styles.compactNameCol}>
            <Text
              numberOfLines={1}
              style={[
                styles.compactName,
                {
                  color:
                    item.name.trim().length === 0
                      ? colors.statusOver
                      : colors.textPrimary,
                },
              ]}
            >
              {item.name.trim() || t('review.itemName')}
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.compactSub,
                tabularNums(),
                { color: colors.textSecondary },
              ]}
            >
              {subParts.join(' · ')}
            </Text>
          </View>
          <Animated.View style={kcalPopStyle}>
            <Text
              style={[
                styles.scaledKcal,
                tabularNums(),
                { color: colors.brandPrimary },
              ]}
            >
              {roundedScaledKcal} {t('common.kcal')}
            </Text>
          </Animated.View>
          <Animated.View style={chevronStyle}>
            <ChevronDown size={17} color={colors.textSecondary} />
          </Animated.View>
        </Pressable>

        {expanded && (
          <View style={styles.compactEdit}>
            <View
              style={[
                styles.editableBox,
                styles.nameBox,
                {
                  backgroundColor: colors.glassInner,
                  borderColor:
                    item.name.trim().length === 0
                      ? colors.statusOver
                      : nameFocused
                        ? colors.brandPrimary
                        : colors.glassBorder,
                },
              ]}
            >
              <TextInput
                value={item.name}
                onChangeText={(text) => onChange({ ...item, name: text })}
                onFocus={() => setNameFocused(true)}
                onBlur={() => setNameFocused(false)}
                placeholder={t('review.itemName')}
                placeholderTextColor={colors.textSecondary}
                style={[styles.nameInput, { color: colors.textPrimary }]}
              />
              <Pencil
                size={13}
                color={nameFocused ? colors.brandPrimary : colors.textSecondary}
              />
            </View>

            <View style={styles.compactControlsRow}>
              <View style={styles.portionRow}>
                {prefixText.length > 0 && (
                  <Text
                    numberOfLines={1}
                    style={[styles.unitText, { color: colors.textSecondary }]}
                  >
                    {prefixText}
                  </Text>
                )}
                <View
                  style={[
                    styles.qtyBox,
                    {
                      backgroundColor: colors.glassInner,
                      borderColor: isPortionInvalid
                        ? colors.statusOver
                        : portionFocused
                          ? colors.brandPrimary
                          : colors.glassBorder,
                    },
                  ]}
                >
                  <TextInput
                    value={qtyText}
                    onChangeText={handleQtyChange}
                    onFocus={() => {
                      isQtyFocusedRef.current = true;
                      setPortionFocused(true);
                    }}
                    onBlur={handleQtyBlur}
                    keyboardType="decimal-pad"
                    placeholder="1"
                    placeholderTextColor={colors.textSecondary}
                    style={[
                      styles.qtyInput,
                      tabularNums(),
                      { color: colors.textPrimary },
                    ]}
                  />
                </View>
                {unitDisplay.length > 0 && (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.unitDisplayText,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {unitDisplay}
                  </Text>
                )}
                <View style={styles.stepperGroup}>
                  <Pressable
                    hitSlop={6}
                    onPress={() => handleStepPortion(-1)}
                    accessibilityRole="button"
                    accessibilityLabel="-"
                    style={({ pressed }) => [
                      styles.stepperBtn,
                      {
                        backgroundColor: colors.glassInner,
                        borderColor: colors.glassBorder,
                        opacity: pressed ? 0.72 : 1,
                        transform: [{ scale: pressed ? 0.92 : 1 }],
                      },
                    ]}
                  >
                    <Minus size={13} color={colors.textPrimary} />
                  </Pressable>
                  <Pressable
                    hitSlop={6}
                    onPress={() => handleStepPortion(1)}
                    accessibilityRole="button"
                    accessibilityLabel="+"
                    style={({ pressed }) => [
                      styles.stepperBtn,
                      {
                        backgroundColor: colors.glassInner,
                        borderColor: colors.glassBorder,
                        opacity: pressed ? 0.72 : 1,
                        transform: [{ scale: pressed ? 0.92 : 1 }],
                      },
                    ]}
                  >
                    <Plus size={13} color={colors.textPrimary} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.multiplierGroup}>
                {!isPresetMultiplier && (
                  <View
                    style={[
                      styles.multChip,
                      {
                        backgroundColor: colors.brandPrimary,
                        borderColor: colors.brandPrimary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.multText,
                        tabularNums(),
                        { color: colors.textInverse },
                      ]}
                    >
                      {formatQuantityNumber(item.quantityMultiplier)}x
                    </Text>
                  </View>
                )}
                {MULTIPLIERS.map((mult) => {
                  const active = Math.abs(item.quantityMultiplier - mult) < 0.01;
                  return (
                    <Pressable
                      key={mult}
                      onPress={() => handleSelectMultiplier(mult)}
                      style={({ pressed }) => [
                        styles.multChip,
                        {
                          backgroundColor: active
                            ? colors.brandPrimary
                            : colors.glassInner,
                          borderColor: active
                            ? colors.brandPrimary
                            : colors.glassBorder,
                          transform: [{ scale: pressed ? 0.94 : 1 }],
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.multText,
                          tabularNums(),
                          {
                            color: active
                              ? colors.textInverse
                              : colors.textSecondary,
                          },
                        ]}
                      >
                        {mult}x
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {canDelete && (
                <Pressable
                  hitSlop={8}
                  onPress={onDelete}
                  style={styles.iconBtn}
                  accessibilityRole="button"
                  accessibilityLabel={t('common.delete')}
                >
                  <Trash2 size={16} color={colors.statusOver} />
                </Pressable>
              )}
            </View>
            {numericEditGrid}
          </View>
        )}
      </View>
    );
  }

  return (
    <GlassCard radius={18} contentStyle={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.titleCol}>
          <View
            style={[
              styles.editableBox,
              styles.nameBox,
              {
                backgroundColor: colors.glassInner,
                borderColor:
                  item.name.trim().length === 0
                    ? colors.statusOver
                    : nameFocused
                      ? colors.brandPrimary
                      : colors.glassBorder,
              },
            ]}
          >
            <TextInput
              value={item.name}
              onChangeText={(text) => onChange({ ...item, name: text })}
              onFocus={() => setNameFocused(true)}
              onBlur={() => setNameFocused(false)}
              placeholder={t('review.itemName')}
              placeholderTextColor={colors.textSecondary}
              style={[styles.nameInput, { color: colors.textPrimary }]}
            />
            <Pencil
              size={13}
              color={nameFocused ? colors.brandPrimary : colors.textSecondary}
            />
          </View>

          <View style={styles.portionRow}>
            {prefixText.length > 0 && (
              <Text
                numberOfLines={1}
                style={[styles.unitText, { color: colors.textSecondary }]}
              >
                {prefixText}
              </Text>
            )}

            <View
              style={[
                styles.qtyBox,
                {
                  backgroundColor: colors.glassInner,
                  borderColor: isPortionInvalid
                    ? colors.statusOver
                    : portionFocused
                      ? colors.brandPrimary
                      : colors.glassBorder,
                },
              ]}
            >
              <TextInput
                value={qtyText}
                onChangeText={handleQtyChange}
                onFocus={() => {
                  isQtyFocusedRef.current = true;
                  setPortionFocused(true);
                }}
                onBlur={handleQtyBlur}
                keyboardType="decimal-pad"
                placeholder="1"
                placeholderTextColor={colors.textSecondary}
                style={[
                  styles.qtyInput,
                  tabularNums(),
                  { color: colors.textPrimary },
                ]}
              />
            </View>

            {unitDisplay.length > 0 && (
              <Text
                numberOfLines={1}
                style={[styles.unitDisplayText, { color: colors.textSecondary }]}
              >
                {unitDisplay}
              </Text>
            )}

            <View style={styles.stepperGroup}>
              <Pressable
                hitSlop={6}
                onPress={() => handleStepPortion(-1)}
                accessibilityRole="button"
                accessibilityLabel="-"
                style={({ pressed }) => [
                  styles.stepperBtn,
                  {
                    backgroundColor: colors.glassInner,
                    borderColor: colors.glassBorder,
                    opacity: pressed ? 0.72 : 1,
                    transform: [{ scale: pressed ? 0.92 : 1 }],
                  },
                ]}
              >
                <Minus size={13} color={colors.textPrimary} />
              </Pressable>
              <Pressable
                hitSlop={6}
                onPress={() => handleStepPortion(1)}
                accessibilityRole="button"
                accessibilityLabel="+"
                style={({ pressed }) => [
                  styles.stepperBtn,
                  {
                    backgroundColor: colors.glassInner,
                    borderColor: colors.glassBorder,
                    opacity: pressed ? 0.72 : 1,
                    transform: [{ scale: pressed ? 0.92 : 1 }],
                  },
                ]}
              >
                <Plus size={13} color={colors.textPrimary} />
              </Pressable>
            </View>
          </View>

          {massLabel ? (
            <Text
              style={[
                styles.massBadge,
                tabularNums(),
                { color: colors.textSecondary },
              ]}
            >
              · {massLabel}
            </Text>
          ) : null}
        </View>

        <View style={styles.rightCol}>
          <Animated.View style={kcalPopStyle}>
            <Text
              style={[
                styles.scaledKcal,
                tabularNums(),
                { color: colors.brandPrimary },
              ]}
            >
              {roundedScaledKcal} {t('common.kcal')}
            </Text>
          </Animated.View>
          <View style={styles.actionBtns}>
            <Pressable
              hitSlop={8}
              onPress={() => {
                hapticSelection();
                toggleExpanded();
              }}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.edit')}
            >
              <Animated.View style={chevronStyle}>
                <ChevronDown size={18} color={colors.textSecondary} />
              </Animated.View>
            </Pressable>
            {canDelete && (
              <Pressable
                hitSlop={8}
                onPress={onDelete}
                style={styles.iconBtn}
                accessibilityRole="button"
                accessibilityLabel={t('common.delete')}
              >
                <Trash2 size={16} color={colors.statusOver} />
              </Pressable>
            )}
          </View>
        </View>
      </View>

      <View style={styles.summaryAndMultRow}>
        <View style={styles.macrosSummary}>
          <Text
            numberOfLines={1}
            style={[
              styles.macroText,
              tabularNums(),
              { color: colors.macroProtein },
            ]}
          >
            {t('common.proteinShort')} {scaled.proteinG}g
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.macroText,
              tabularNums(),
              { color: colors.macroCarbs },
            ]}
          >
            {t('common.carbsShort')} {scaled.carbsG}g
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.macroText, tabularNums(), { color: colors.macroFat }]}
          >
            {t('common.fatShort')} {scaled.fatG}g
          </Text>
        </View>

        <View style={styles.multiplierGroup}>
          {!isPresetMultiplier && (
            <View
              style={[
                styles.multChip,
                {
                  backgroundColor: colors.brandPrimary,
                  borderColor: colors.brandPrimary,
                },
              ]}
            >
              <Text
                style={[
                  styles.multText,
                  tabularNums(),
                  { color: colors.textInverse },
                ]}
              >
                {formatQuantityNumber(item.quantityMultiplier)}x
              </Text>
            </View>
          )}
          {MULTIPLIERS.map((mult) => {
            const active = Math.abs(item.quantityMultiplier - mult) < 0.01;
            return (
              <Pressable
                key={mult}
                onPress={() => handleSelectMultiplier(mult)}
                style={({ pressed }) => [
                  styles.multChip,
                  {
                    backgroundColor: active
                      ? colors.brandPrimary
                      : colors.glassInner,
                    borderColor: active
                      ? colors.brandPrimary
                      : colors.glassBorder,
                    transform: [{ scale: pressed ? 0.94 : 1 }],
                  },
                ]}
              >
                <Text
                  style={[
                    styles.multText,
                    tabularNums(),
                    {
                      color: active ? colors.textInverse : colors.textSecondary,
                    },
                  ]}
                >
                  {mult}x
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {expanded && numericEditGrid}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md + 2,
    paddingVertical: SPACING.md,
  },
  compactNameCol: {
    flex: 1,
    gap: 2,
  },
  compactName: {
    fontSize: 15.5,
    fontWeight: '700',
  },
  compactSub: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  compactEdit: {
    paddingHorizontal: SPACING.md + 2,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
  },
  compactControlsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  card: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  titleCol: {
    flex: 1,
    gap: 6,
  },
  editableBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.sm,
    gap: 6,
  },
  nameBox: {
    paddingVertical: 5,
  },
  nameInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 0,
  },
  portionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  qtyBox: {
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    minWidth: 46,
  },
  qtyInput: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 0,
    minWidth: 28,
  },
  unitText: {
    fontSize: 13,
    fontWeight: '600',
  },
  unitDisplayText: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  stepperBtn: {
    width: 28,
    height: 28,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  massBadge: {
    fontSize: 12,
    fontWeight: '500',
    paddingLeft: 2,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  scaledKcal: {
    fontSize: 15,
    fontWeight: '800',
  },
  actionBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  iconBtn: {
    padding: 2,
  },
  summaryAndMultRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    rowGap: SPACING.xs,
  },
  macrosSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  macroText: {
    fontSize: 12,
    fontWeight: '600',
  },
  multiplierGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  multChip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADII.pill,
    borderWidth: 1,
  },
  multText: {
    fontSize: 12,
    fontWeight: '700',
  },
  editGrid: {
    borderTopWidth: 1,
    paddingTop: SPACING.sm,
    gap: SPACING.sm,
  },
  baseUnitHint: {
    fontSize: 11,
    fontWeight: '600',
  },
  gridRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  fieldCol: {
    flex: 1,
    gap: 4,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  numInput: {
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs + 2,
    fontSize: 14,
    fontWeight: '600',
  },
});
