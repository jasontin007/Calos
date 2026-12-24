import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import zhTW from '../i18n/zh-TW.json';

function flattenKeys(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    flattenKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe('i18n keys', () => {
  it('zh-TW and en have identical key sets', () => {
    expect(flattenKeys(zhTW).sort()).toEqual(flattenKeys(en).sort());
  });

  it('meal detail note label exists in both locales', () => {
    expect(zhTW.mealDetail.addNote).toBe('加備註');
    expect(en.mealDetail.addNote).toBe('Add note');
  });
});
