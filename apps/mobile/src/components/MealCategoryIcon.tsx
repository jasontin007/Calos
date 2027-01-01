import React from 'react';
import { Platform } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { MealCategory } from '@calos/shared';

export type MealIconKind =
  | 'drink'
  | 'protein_bowl'
  | 'dim_sum'
  | 'rice_noodle'
  | 'other';

const TITLE_ICON_RULES: readonly (readonly [readonly string[], MealIconKind])[] =
  [
    [
      [
        '珍珠奶茶',
        '奶茶',
        '拿鐵',
        '咖啡',
        '烏龍',
        '果汁',
        '汽水',
        '可樂',
        '抹茶',
        '飲',
        '茶',
        'coffee',
        'latte',
        'espresso',
        'cappuccino',
        'tea',
        'boba',
        'juice',
        'smoothie',
        'soda',
        'cola',
        'drink',
      ],
      'drink',
    ],
    [
      [
        '蝦餃',
        '燒賣',
        '點心',
        '小籠包',
        '湯包',
        '雲吞',
        '餃',
        '包',
        'dim sum',
        'dumpling',
        'wonton',
        'bao',
        'siu mai',
      ],
      'dim_sum',
    ],
    [
      [
        '叉燒',
        '兩餸',
        '雙餸',
        '便當',
        '壽司',
        '刺身',
        '意粉',
        '通粉',
        '拉麵',
        '米線',
        '河粉',
        '湯麵',
        '麵',
        '粉',
        '飯',
        '粥',
        '丼',
        'rice',
        'noodle',
        'ramen',
        'pasta',
        'sushi',
        'bento',
        'congee',
      ],
      'rice_noodle',
    ],
    [
      [
        '藜麥碗',
        '雞胸',
        '沙律',
        '沙拉',
        '乳酪',
        '優格',
        '牛油果',
        '燕麥',
        '水煮蛋',
        '炒蛋',
        '蛋',
        'chicken',
        'salad',
        'yogurt',
        'bowl',
        'avocado',
        'oat',
        'egg',
        'protein',
      ],
      'protein_bowl',
    ],
  ];

export function resolveMealIconKind(
  title: string | null | undefined,
  category?: MealCategory | null
): MealIconKind {
  const normalized = (title ?? '').toLowerCase();
  if (normalized) {
    for (const [keywords, kind] of TITLE_ICON_RULES) {
      if (keywords.some((kw) => normalized.includes(kw))) {
        return kind;
      }
    }
  }
  switch (category) {
    case 'drink':
      return 'drink';
    case 'dim_sum':
      return 'dim_sum';
    case 'rice_noodle':
    case 'two_dish':
    case 'soup_noodle':
      return 'rice_noodle';
    case 'packaged':
    case 'other':
    default:
      return 'other';
  }
}

export interface MealCategoryIconProps {
  title: string | null | undefined;
  category?: MealCategory | null;
  size?: number;
  color: string;
}

/**
 * Monochrome 24x24 line icon matching the Flagship / iOS 26 Option A design.
 */
export function MealCategoryIcon({
  title,
  category,
  size = 18,
  color,
}: MealCategoryIconProps) {
  const kind = resolveMealIconKind(title, category);
  const svgA11yProps =
    Platform.OS === 'web' ? {} : { accessibilityElementsHidden: true };

  switch (kind) {
    case 'drink':
      return (
        <Svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          {...svgA11yProps}
        >
          <Path
            d="M17 8h1a4 4 0 0 1 0 8h-1"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M6 2v3M10 2v3M14 2v3"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'protein_bowl':
      return (
        <Svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          {...svgA11yProps}
        >
          <Path
            d="M4 12h16a8 8 0 0 1-16 0Z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M7 12c0-2.5 2-4.5 5-4.5s5 2 5 4.5"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M9.5 19.5h5"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'dim_sum':
      return (
        <Svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          {...svgA11yProps}
        >
          <Circle
            cx={12}
            cy={13}
            r={7}
            stroke={color}
            strokeWidth={1.8}
          />
          <Path
            d="M9 11c.8-1 2.2-1 3 0s2.2 1 3 0"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M12 6V4"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'rice_noodle':
      return (
        <Svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          {...svgA11yProps}
        >
          <Path
            d="M3 12h18a9 9 0 0 1-18 0Z"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M7 12c.5-3 2.5-5 5-5s4.5 2 5 5"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="m15 5 5-2"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    default:
      return (
        <Svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          {...svgA11yProps}
        >
          <Path
            d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M7 2v20"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"
            stroke={color}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
  }
}
