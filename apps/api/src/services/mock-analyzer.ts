import {
  recomputeAnalysisTotals,
  round1,
  type AnalyzedFoodItem,
  type AnalyzeLabelRequest,
  type AnalyzePhotoRequest,
  type AnalyzeRefineRequest,
  type AnalyzeTextRequest,
  type FoodAnalysisResponse,
  type LabelAnalysisResponse,
  type Locale,
} from '@calos/shared';

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildNotFoodResponse(locale: Locale): FoodAnalysisResponse {
  return recomputeAnalysisTotals({
    status: 'not_food',
    sourceKind: 'photo_food',
    mealTitle: locale === 'zh-TW' ? '非食物圖片' : 'Not food',
    suggestedMealType: 'snack',
    confidence: 'high',
    category: 'other',
    items: [],
    totalCalories: 0,
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    totalSugarG: null,
    totalSodiumMg: null,
    notes:
      locale === 'zh-TW'
        ? '這張圖片似乎不包含食物、飲料或營養標示，請改拍餐點或使用文字輸入。'
        : 'This image does not appear to contain food, a beverage, or a nutrition label.',
  });
}

function buildLabelResponse(locale: Locale): FoodAnalysisResponse {
  const isZh = locale === 'zh-TW';
  return recomputeAnalysisTotals({
    status: 'ok',
    sourceKind: 'photo_label',
    mealTitle: isZh ? '無糖高纖豆漿（營養標示）' : 'Unsweetened Soy Milk (Nutrition Label)',
    suggestedMealType: 'breakfast',
    confidence: 'high',
    category: 'packaged',
    assumption: isZh ? '按包裝標示每份份量換算' : 'Based on the labelled serving size',
    items: [
      {
        name: isZh ? '無糖高纖豆漿' : 'Unsweetened High-Fiber Soy Milk',
        portionLabel: isZh ? '1 瓶 (400ml)' : '1 bottle (400ml)',
        estimatedGrams: 400,
        calories: 162,
        proteinG: 14.4,
        carbsG: 10.8,
        fatG: 7.2,
        sugarG: 1.6,
        sodiumMg: 160,
      },
    ],
    totalCalories: 0,
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    totalSugarG: null,
    totalSodiumMg: null,
    notes: isZh
      ? 'Mock 模式：依包裝營養標示每份 400ml 換算整瓶數值。'
      : 'Mock mode: Transcribed from packaged nutrition facts label (400ml bottle).',
  });
}

function buildLatteResponse(locale: Locale, sourceKind: 'photo_food' | 'text_ai'): FoodAnalysisResponse {
  const isZh = locale === 'zh-TW';
  return recomputeAnalysisTotals({
    status: 'ok',
    sourceKind,
    mealTitle: isZh ? '冰拿鐵與可頌' : 'Iced Latte & Butter Croissant',
    suggestedMealType: 'breakfast',
    confidence: 'high',
    category: 'other',
    assumption: isZh ? '按一般一人份量估算' : 'Based on a regular single serving',
    items: [
      {
        name: isZh ? '冰拿鐵（全脂奶）' : 'Iced Latte (Whole Milk)',
        portionLabel: isZh ? '1 大杯 (450ml)' : '1 large cup (450ml)',
        estimatedGrams: 450,
        calories: 195,
        proteinG: 9.5,
        carbsG: 18.5,
        fatG: 9.0,
        sugarG: null,
        sodiumMg: null,
      },
      {
        name: isZh ? '法式奶油可頌' : 'Butter Croissant',
        portionLabel: isZh ? '1 個' : '1 piece',
        estimatedGrams: 65,
        calories: 265,
        proteinG: 5.5,
        carbsG: 28.0,
        fatG: 14.5,
        sugarG: null,
        sodiumMg: null,
      },
    ],
    totalCalories: 0,
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    totalSugarG: null,
    totalSodiumMg: null,
    notes: isZh
      ? 'Mock 模式：已估算全脂牛奶拿鐵與烘焙可頌的熱量與巨量營養素。'
      : 'Mock mode: Estimated calories and macros for iced whole-milk latte and croissant.',
  });
}

function buildTeaDrinkResponse(
  locale: Locale,
  sourceKind: 'photo_food' | 'text_ai'
): FoodAnalysisResponse {
  const isZh = locale === 'zh-TW';
  return recomputeAnalysisTotals({
    status: 'ok',
    sourceKind,
    mealTitle: isZh ? '手搖茉莉綠茶（正常糖）' : 'Hand-shaken Jasmine Green Tea (Regular Sugar)',
    suggestedMealType: 'snack',
    confidence: 'high',
    category: 'drink',
    assumption: isZh ? '按全糖、中杯估算' : 'Based on full sugar, medium cup',
    items: [
      {
        name: isZh ? '茉莉綠茶（含蔗糖）' : 'Jasmine Green Tea (Sweetened)',
        portionLabel: isZh ? '1 大杯 (700ml)' : '1 large cup (700ml)',
        estimatedGrams: 700,
        calories: 160,
        proteinG: 0,
        carbsG: 40.0,
        fatG: 0,
        sugarG: null,
        sodiumMg: null,
      },
    ],
    totalCalories: 0,
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    totalSugarG: null,
    totalSodiumMg: null,
    notes: isZh
      ? 'Mock 模式：以正常糖手搖飲基準估算，可依微糖或無糖備註自動調整。'
      : 'Mock mode: Estimated at regular sugar level; adjusts with less-sugar or unsweetened notes.',
  });
}

function buildBentoResponse(locale: Locale, sourceKind: 'photo_food' | 'text_ai'): FoodAnalysisResponse {
  const isZh = locale === 'zh-TW';
  return recomputeAnalysisTotals({
    status: 'ok',
    sourceKind,
    mealTitle: isZh ? '滷雞腿便當與配菜' : 'Braised Chicken Drumstick Bento',
    suggestedMealType: 'lunch',
    confidence: 'medium',
    category: 'two_dish',
    assumption: isZh ? '按正常飯量、一般油量及汁量估算' : 'Based on normal rice, regular oil and sauce',
    items: [
      {
        name: isZh ? '滷雞腿（帶皮）' : 'Braised Chicken Drumstick (with skin)',
        portionLabel: isZh ? '1 支' : '1 drumstick',
        estimatedGrams: 160,
        calories: 340,
        proteinG: 26.0,
        carbsG: 4.5,
        fatG: 24.0,
        sugarG: null,
        sodiumMg: null,
      },
      {
        name: isZh ? '白飯' : 'Steamed White Rice',
        portionLabel: isZh ? '1 碗' : '1 bowl',
        estimatedGrams: 200,
        calories: 260,
        proteinG: 5.0,
        carbsG: 57.0,
        fatG: 0.6,
        sugarG: null,
        sodiumMg: null,
      },
      {
        name: isZh ? '炒青菜與配菜' : 'Stir-fried Seasonal Greens & Sides',
        portionLabel: isZh ? '2 格' : '2 side portions',
        estimatedGrams: 140,
        calories: 135,
        proteinG: 4.5,
        carbsG: 10.5,
        fatG: 8.5,
        sugarG: null,
        sodiumMg: null,
      },
      {
        name: isZh ? '滷蛋' : 'Braised Tea Egg',
        portionLabel: isZh ? '1 顆' : '1 egg',
        estimatedGrams: 55,
        calories: 78,
        proteinG: 6.5,
        carbsG: 1.0,
        fatG: 5.3,
        sugarG: null,
        sodiumMg: null,
      },
    ],
    totalCalories: 0,
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    totalSugarG: null,
    totalSodiumMg: null,
    notes: isZh
      ? 'Mock 模式：依常見台式便當份量與烹調用油進行估算。'
      : 'Mock mode: Estimated using standard Taiwanese bento portions and cooking oil.',
  });
}

function buildSaladBowlResponse(locale: Locale, sourceKind: 'photo_food' | 'text_ai'): FoodAnalysisResponse {
  const isZh = locale === 'zh-TW';
  return recomputeAnalysisTotals({
    status: 'ok',
    sourceKind,
    mealTitle: isZh ? '舒肥雞胸藜麥沙拉碗' : 'Grilled Chicken Quinoa Salad Bowl',
    suggestedMealType: 'lunch',
    confidence: 'high',
    category: 'other',
    assumption: isZh ? '按一般一人份量估算' : 'Based on a regular single serving',
    items: [
      {
        name: isZh ? '舒肥雞胸肉' : 'Grilled Chicken Breast',
        portionLabel: isZh ? '150g' : '150g',
        estimatedGrams: 150,
        calories: 198,
        proteinG: 36.0,
        carbsG: 0,
        fatG: 4.5,
        sugarG: null,
        sodiumMg: null,
      },
      {
        name: isZh ? '熟藜麥與綜合生菜' : 'Cooked Quinoa & Mixed Greens',
        portionLabel: isZh ? '1 碗' : '1 bowl',
        estimatedGrams: 180,
        calories: 155,
        proteinG: 5.5,
        carbsG: 26.0,
        fatG: 2.8,
        sugarG: null,
        sodiumMg: null,
      },
      {
        name: isZh ? '胡麻沙拉醬' : 'Roasted Sesame Dressing',
        portionLabel: isZh ? '1 湯匙' : '1 tbsp',
        estimatedGrams: 20,
        calories: 85,
        proteinG: 0.8,
        carbsG: 3.2,
        fatG: 7.6,
        sugarG: null,
        sodiumMg: null,
      },
    ],
    totalCalories: 0,
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    totalSugarG: null,
    totalSodiumMg: null,
    notes: isZh
      ? 'Mock 模式：已計入沙拉醬熱量估算。'
      : 'Mock mode: Includes estimated dressing calories and macros.',
  });
}

const RICE_ITEM_PATTERN = /飯|rice/i;
const POULTRY_MEAT_PATTERN = /雞|chicken|腿|drumstick|肉|duck|pork/i;
const DRINK_ITEM_PATTERN = /茶|拿鐵|飲料|豆漿|milk|tea|latte|coffee|drink|soy/i;

function scaleItem(item: AnalyzedFoodItem, factor: number, labelSuffix?: string): AnalyzedFoodItem {
  return {
    ...item,
    portionLabel: labelSuffix ? `${item.portionLabel} (${labelSuffix})` : item.portionLabel,
    estimatedGrams: round1(item.estimatedGrams * factor),
    calories: round1(item.calories * factor),
    proteinG: round1(item.proteinG * factor),
    carbsG: round1(item.carbsG * factor),
    fatG: round1(item.fatG * factor),
    sugarG: item.sugarG === null ? null : round1(item.sugarG * factor),
    sodiumMg: item.sodiumMg === null ? null : Math.round(item.sodiumMg * factor),
  };
}

export interface ModifierOptions {
  fallbackScaleOnNoMatch?: boolean;
  rawInstruction?: string;
}

export function applyPortionAndPrepModifiers(
  meal: FoodAnalysisResponse,
  hintText: string,
  locale: Locale,
  options: ModifierOptions = {}
): FoodAnalysisResponse {
  if (meal.status === 'not_food' || meal.status === 'unclear') {
    return recomputeAnalysisTotals(meal);
  }

  const trimmedHint = hintText.trim();
  if (!trimmedHint) {
    return recomputeAnalysisTotals(meal);
  }

  const isZh = locale === 'zh-TW';
  let items = meal.items.map((item) => ({ ...item }));
  const appliedNotes: string[] = [];

  const isNoRice = /不吃飯|去飯|不要飯|免飯|no\s+rice|without\s+rice/i.test(trimmedHint);
  const isHalfRice =
    !isNoRice &&
    (/飯減半|半飯|半碗飯|少飯|half\s+rice|less\s+rice/i.test(trimmedHint) ||
      (/半碗/.test(trimmedHint) && /飯|rice/i.test(trimmedHint)));

  const hintWithoutSpecificHalf = trimmedHint.replace(/half\s+(?:rice|sugar)/gi, '');
  const isWholeHalf =
    /吃一半|只吃一半|半份|half\s+portion|ate\s+half|\bhalf\b/i.test(hintWithoutSpecificHalf) ||
    (/半碗/.test(trimmedHint) && !isHalfRice);

  const isSkinless = /去皮|沒吃皮|無皮|skinless|no\s+skin/i.test(trimmedHint);
  const isSugarFree = /無糖|去糖|unsweetened|no\s+sugar|sugar[- ]?free/i.test(trimmedHint);
  const isLessSugar =
    !isSugarFree &&
    /微糖|少糖|半糖|三分糖|五分糖|less\s+sugar|low\s+sugar|half\s+sugar/i.test(trimmedHint);

  if (isSkinless) {
    let matchedMeat = false;
    items = items.map((item) => {
      if (POULTRY_MEAT_PATTERN.test(item.name)) {
        matchedMeat = true;
        const alreadyTagged = /去皮|skinless/i.test(item.name);
        return {
          ...item,
          name: alreadyTagged
            ? item.name
            : isZh
              ? `${item.name}（去皮）`
              : `${item.name} (skinless)`,
          estimatedGrams: round1(item.estimatedGrams * 0.85),
          calories: round1(item.calories * 0.72),
          proteinG: round1(item.proteinG * 0.96),
          fatG: round1(item.fatG * 0.45),
        };
      }
      return item;
    });
    if (matchedMeat) {
      appliedNotes.push(isZh ? '已去皮並扣除雞皮油脂熱量' : 'removed skin fat and calories');
    }
  }

  if (isSugarFree || isLessSugar) {
    let matchedDrink = false;
    const carbReductionCap = isSugarFree ? 20 : 10;
    items = items.map((item) => {
      if (DRINK_ITEM_PATTERN.test(item.name)) {
        matchedDrink = true;
        const reducedCarbs = Math.max(0, round1(item.carbsG - carbReductionCap));
        const carbDelta = Math.max(0, round1(item.carbsG - reducedCarbs));
        const sugarTag = isSugarFree
          ? isZh
            ? '無糖'
            : 'unsweetened'
          : isZh
            ? '微糖'
            : 'less sugar';
        return {
          ...item,
          name: isZh ? `${item.name}（${sugarTag}）` : `${item.name} (${sugarTag})`,
          carbsG: reducedCarbs,
          sugarG:
            item.sugarG === null
              ? null
              : Math.max(0, round1(item.sugarG - carbDelta)),
          calories: Math.max(0, round1(item.calories - carbDelta * 4)),
        };
      }
      return item;
    });
    if (matchedDrink) {
      appliedNotes.push(
        isSugarFree
          ? isZh
            ? '飲品已調整為無糖'
            : 'adjusted drink to unsweetened'
          : isZh
            ? '飲品已依少糖/微糖扣除糖分熱量'
            : 'reduced drink sugar calories'
      );
    }
  }

  if (isNoRice) {
    const hasRice = items.some((item) => RICE_ITEM_PATTERN.test(item.name));
    if (hasRice) {
      const nonRiceItems = items.filter((item) => !RICE_ITEM_PATTERN.test(item.name));
      if (nonRiceItems.length > 0) {
        items = nonRiceItems;
      } else {
        items = items.map((item) => ({
          ...item,
          portionLabel: isZh ? `${item.portionLabel} (去飯)` : `${item.portionLabel} (no rice)`,
          estimatedGrams: 0,
          calories: 0,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
          sugarG: item.sugarG === null ? null : 0,
          sodiumMg: item.sodiumMg === null ? null : 0,
        }));
      }
      appliedNotes.push(isZh ? '已扣除白飯（不吃飯）' : 'omitted rice');
    }
  } else if (isHalfRice) {
    let matchedRice = false;
    items = items.map((item) => {
      if (RICE_ITEM_PATTERN.test(item.name)) {
        matchedRice = true;
        return scaleItem(item, 0.5, isZh ? '飯減半' : 'half rice');
      }
      return item;
    });
    if (matchedRice) {
      appliedNotes.push(isZh ? '白飯份量已減半' : 'halved rice portion');
    }
  }

  if (isWholeHalf) {
    items = items.map((item) => scaleItem(item, 0.5, isZh ? '吃一半' : 'half portion'));
    appliedNotes.push(isZh ? '整餐份量已依「吃一半」調整為 0.5x' : 'halved entire meal portion (0.5x)');
  }

  if (appliedNotes.length === 0) {
    if (options.fallbackScaleOnNoMatch) {
      items = items.map((item) => scaleItem(item, 0.85));
      const label = options.rawInstruction ?? trimmedHint;
      return recomputeAnalysisTotals({
        ...meal,
        items,
        notes: isZh
          ? `Mock 模式已套用微調指令：「${label}」。`
          : `Mock mode applied refinement: "${label}".`,
      });
    }
    return recomputeAnalysisTotals(meal);
  }

  const summary = isZh
    ? `Mock 模式已套用調整：${appliedNotes.join('、')}。`
    : `Mock mode applied adjustments: ${appliedNotes.join('; ')}.`;

  return recomputeAnalysisTotals({
    ...meal,
    items,
    notes: summary,
  });
}

export async function mockAnalyzePhoto(
  req: AnalyzePhotoRequest,
  delayMs: number
): Promise<FoodAnalysisResponse> {
  await sleep(delayMs);

  const rawNote = req.note ?? '';
  const hint = rawNote.toLowerCase();

  if (
    hint.includes('非食物') ||
    hint.includes('not food') ||
    hint.includes('non-food') ||
    hint.includes('not_food')
  ) {
    return buildNotFoodResponse(req.locale);
  }

  let baseMeal: FoodAnalysisResponse;

  if (hint.includes('營養標示') || hint.includes('label')) {
    baseMeal = buildLabelResponse(req.locale);
  } else if (hint.includes('雞腿') || hint.includes('便當') || hint.includes('bento')) {
    baseMeal = buildBentoResponse(req.locale, 'photo_food');
  } else if (hint.includes('沙拉') || hint.includes('salad') || hint.includes('雞胸')) {
    baseMeal = buildSaladBowlResponse(req.locale, 'photo_food');
  } else if (
    hint.includes('拿鐵') ||
    hint.includes('latte') ||
    hint.includes('coffee') ||
    hint.includes('咖啡')
  ) {
    baseMeal = buildLatteResponse(req.locale, 'photo_food');
  } else if (
    hint.includes('奶茶') ||
    hint.includes('紅茶') ||
    hint.includes('綠茶') ||
    hint.includes('烏龍') ||
    hint.includes('手搖') ||
    hint.includes('boba') ||
    hint.includes('tea')
  ) {
    baseMeal = buildTeaDrinkResponse(req.locale, 'photo_food');
  } else {
    baseMeal = buildBentoResponse(req.locale, 'photo_food');
  }

  return applyPortionAndPrepModifiers(baseMeal, rawNote, req.locale);
}

export async function mockAnalyzeText(
  req: AnalyzeTextRequest,
  delayMs: number
): Promise<FoodAnalysisResponse> {
  await sleep(delayMs);

  const rawText = req.text;
  const hint = rawText.toLowerCase();

  if (
    hint.includes('非食物') ||
    hint.includes('not food') ||
    hint.includes('non-food') ||
    hint.includes('not_food')
  ) {
    return buildNotFoodResponse(req.locale);
  }

  let baseMeal: FoodAnalysisResponse;

  if (hint.includes('雞腿') || hint.includes('便當') || hint.includes('bento')) {
    baseMeal = buildBentoResponse(req.locale, 'text_ai');
  } else if (hint.includes('沙拉') || hint.includes('salad') || hint.includes('雞胸')) {
    baseMeal = buildSaladBowlResponse(req.locale, 'text_ai');
  } else if (
    hint.includes('拿鐵') ||
    hint.includes('latte') ||
    hint.includes('咖啡') ||
    hint.includes('coffee')
  ) {
    baseMeal = buildLatteResponse(req.locale, 'text_ai');
  } else if (
    hint.includes('奶茶') ||
    hint.includes('紅茶') ||
    hint.includes('綠茶') ||
    hint.includes('烏龍') ||
    hint.includes('手搖') ||
    hint.includes('boba') ||
    hint.includes('tea')
  ) {
    baseMeal = buildTeaDrinkResponse(req.locale, 'text_ai');
  } else {
    const isZh = req.locale === 'zh-TW';
    baseMeal = recomputeAnalysisTotals({
      status: 'ok',
      sourceKind: 'text_ai',
      mealTitle: rawText.length > 36 ? `${rawText.slice(0, 36)}...` : rawText,
      suggestedMealType: 'lunch',
      confidence: 'medium',
      category: 'other',
      assumption: isZh ? '按一般一人份量估算' : 'Based on a regular single serving',
      items: [
        {
          name: rawText,
          portionLabel: isZh ? '1 份' : '1 serving',
          estimatedGrams: 320,
          calories: 480,
          proteinG: 24.0,
          carbsG: 54.0,
          fatG: 18.0,
          sugarG: null,
          sodiumMg: null,
        },
      ],
      totalCalories: 0,
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      totalSugarG: null,
      totalSodiumMg: null,
      notes: isZh
        ? 'Mock 模式：依文字描述產生估算餐點營養成分。'
        : 'Mock mode: Estimated nutrition values from text description.',
    });
  }

  return applyPortionAndPrepModifiers(baseMeal, rawText, req.locale);
}

export async function mockRefineMeal(
  req: AnalyzeRefineRequest,
  delayMs: number
): Promise<FoodAnalysisResponse> {
  await sleep(delayMs);

  return applyPortionAndPrepModifiers(req.currentMeal, req.instruction, req.locale, {
    fallbackScaleOnNoMatch: true,
    rawInstruction: req.instruction,
  });
}

/**
 * Mock label transcription: a per-100g biscuit label with net content,
 * so portion conversion (quarter/half/whole pack) can be exercised
 * offline. A note containing "unclear" / "模糊" returns the unclear
 * shape (all numbers null) for testing the retake flow.
 */
export async function mockAnalyzeLabel(
  req: AnalyzeLabelRequest,
  delayMs: number
): Promise<LabelAnalysisResponse> {
  await sleep(delayMs);
  const isZh = req.locale === 'zh-TW';
  const hint = (req.note ?? '').toLowerCase();

  if (hint.includes('unclear') || hint.includes('模糊') || hint.includes('唔清')) {
    return {
      status: 'unclear',
      sourceKind: 'photo_label',
      productName: null,
      basis: null,
      servingSize: null,
      servingUnit: null,
      servingsPerPackage: null,
      netContent: null,
      netContentUnit: null,
      calories: null,
      proteinG: null,
      carbsG: null,
      sugarG: null,
      fatG: null,
      sodiumMg: null,
      suggestedMealType: 'snack',
      confidence: 'low',
      notes: isZh
        ? 'Mock 模式：標籤模糊，無法清晰讀取數值，請靠近對焦後重拍，或改用文字輸入。'
        : 'Mock mode: label too blurry to read. Please retake a closer photo or enter the food as text.',
    };
  }

  return {
    status: 'ok',
    sourceKind: 'photo_label',
    productName: isZh ? '燕麥餅乾' : 'Oat Biscuits',
    basis: 'per_100g',
    servingSize: null,
    servingUnit: null,
    servingsPerPackage: null,
    netContent: 200,
    netContentUnit: 'g',
    calories: 450,
    proteinG: 6,
    carbsG: 65,
    sugarG: 18,
    fatG: 18,
    sodiumMg: 320,
    suggestedMealType: 'snack',
    confidence: 'high',
    notes: isZh
      ? 'Mock 模式：依包裝營養標籤每 100 克抄錄，淨含量 200 克。'
      : 'Mock mode: transcribed per 100g from the package label; net content 200g.',
  };
}
