import { describe, expect, it } from 'vitest';
import { mealEmoji } from '../services/meal-emoji';

describe('mealEmoji', () => {
  it('maps common Hong Kong meal titles', () => {
    expect(mealEmoji('珍珠奶茶（少甜）')).toBe('🧋');
    expect(mealEmoji('兩餸飯')).toBe('🍱');
    expect(mealEmoji('叉燒飯')).toBe('🍚');
    expect(mealEmoji('牛肉湯麵')).toBe('🍜');
    expect(mealEmoji('蝦餃燒賣')).toBe('🥟');
    expect(mealEmoji('老火湯')).toBe('🍲');
    expect(mealEmoji('凍咖啡')).toBe('☕');
    expect(mealEmoji('朱古力')).toBe('🍫');
  });

  it('specific keywords win over generic ones', () => {
    expect(mealEmoji('奶茶')).toBe('🧋'); // not 🍵
    expect(mealEmoji('茶餐廳常餐')).toBe('🍱'); // not 🍵
    expect(mealEmoji('牛肉麵')).toBe('🍜'); // not 🥩
    expect(mealEmoji('小籠包')).toBe('🥟'); // not 🍞
  });

  it('maps English titles case-insensitively', () => {
    expect(mealEmoji('Bubble Tea')).toBe('🧋');
    expect(mealEmoji('Chicken Rice')).toBe('🍚');
    expect(mealEmoji('Salmon Sushi')).toBe('🍣');
  });

  it('falls back to category, then a plate', () => {
    expect(mealEmoji('神秘餐', 'drink')).toBe('🧋');
    expect(mealEmoji('神秘餐', 'packaged')).toBe('🍫');
    expect(mealEmoji('神秘餐', 'other')).toBe('🍽️');
    expect(mealEmoji('神秘餐')).toBe('🍽️');
    expect(mealEmoji('')).toBe('🍽️');
    expect(mealEmoji(null)).toBe('🍽️');
    expect(mealEmoji(undefined)).toBe('🍽️');
  });

  it('title beats category', () => {
    expect(mealEmoji('珍珠奶茶', 'rice_noodle')).toBe('🧋');
  });
});
