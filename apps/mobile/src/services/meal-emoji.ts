import type { MealCategory } from '@calos/shared';

/**
 * Placeholder emoji for meal cards without a photo, chosen from the
 * meal title text (then the Quick Chips category when known) so a
 * text-logged 珍珠奶茶 still reads as a drink at a glance. Pure and
 * deterministic: same title, same emoji, on Frequent / Today /
 * Favorites cards alike.
 */

const CATEGORY_EMOJI: Record<MealCategory, string> = {
  drink: '🧋',
  rice_noodle: '🍚',
  two_dish: '🍱',
  soup_noodle: '🍜',
  dim_sum: '🥟',
  packaged: '🍫',
  other: '🍽️',
};

// Ordered most-specific first: 奶茶 must win over 茶, 湯麵 over 湯,
// 炒飯 over 飯 is unnecessary (same emoji) but 牛肉麵 must not land
// on the beef rule before the noodle rule.
const TITLE_RULES: readonly (readonly [readonly string[], string])[] = [
  [['珍珠奶茶', '奶茶', '手搖', 'bubble tea', 'milk tea', 'boba'], '🧋'],
  [['咖啡', '拿鐵', 'coffee', 'latte', 'espresso', 'cappuccino'], '☕'],
  [['果汁', '橙汁', 'juice', 'smoothie', '沙冰'], '🧃'],
  [['啤酒', 'beer'], '🍺'],
  [['紅酒', '白酒', 'wine'], '🍷'],
  [['汽水', '可樂', 'soda', 'cola'], '🥤'],
  [['茶餐', '兩餸', '雙餸'], '🍱'],
  [['茶', 'tea', 'matcha', '抹茶'], '🍵'],
  [['蝦餃', '燒賣', '點心', '餃', '小籠包', '湯包', 'dim sum', 'dumpling', 'wonton', '雲吞'], '🥟'],
  [['湯麵', '拉麵', '米線', '河粉', '麵', '粉', 'noodle', 'ramen', 'pasta', '意粉', '通粉'], '🍜'],
  [['壽司', '刺身', 'sushi', 'sashimi'], '🍣'],
  [['漢堡', 'burger'], '🍔'],
  [['披薩', '薄餅', 'pizza'], '🍕'],
  [['三文治', 'sandwich', '多士', 'toast'], '🥪'],
  [['麵包', '包', 'bread', 'croissant', '牛角'], '🍞'],
  [['沙律', '沙拉', 'salad'], '🥗'],
  [['蛋糕', '甜品', 'cake', 'dessert', '布甸', 'pudding'], '🍰'],
  [['雪糕', '冰淇淋', 'ice cream', 'gelato'], '🍦'],
  [['朱古力', '巧克力', 'chocolate'], '🍫'],
  [['餅乾', '曲奇', 'cookie', 'biscuit'], '🍪'],
  [['湯', 'soup'], '🍲'],
  [['飯', 'rice', '粥', 'congee', 'porridge'], '🍚'],
  [['雞', 'chicken'], '🍗'],
  [['牛', 'beef', 'steak'], '🥩'],
  [['魚', 'fish', 'salmon', '三文魚'], '🐟'],
  [['蝦', 'prawn', 'shrimp'], '🍤'],
  [['蛋', 'egg', 'omelette', 'omelet'], '🍳'],
  [['蘋果', 'apple'], '🍎'],
  [['香蕉', 'banana'], '🍌'],
  [['生果', '水果', 'fruit'], '🍎'],
  [['菜', 'vegetable', 'veggie'], '🥦'],
];

export function mealEmoji(
  title: string | null | undefined,
  category?: MealCategory | null
): string {
  const text = (title ?? '').toLowerCase();
  if (text) {
    for (const [keywords, emoji] of TITLE_RULES) {
      if (keywords.some((keyword) => text.includes(keyword))) {
        return emoji;
      }
    }
  }
  if (category) {
    return CATEGORY_EMOJI[category];
  }
  return '🍽️';
}
