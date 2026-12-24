import { describe, expect, it } from 'vitest';
import {
  applyAndroidPickerEvent,
  applyPickerConfirm,
  dateToDateKey,
  dateToTimeHHmm,
  formatTime12Hour,
  pickerLocale,
  pickerMaximumDate,
  pickerValueFromState,
} from '../services/meal-datetime-picker';

const now = new Date(2026, 11, 24, 18, 30, 0, 0); // 2026-12-24 18:30 local
const current = { dateKey: '2026-12-20', timeText: '12:15' };

describe('meal datetime picker helpers', () => {
  it('formats date key and time', () => {
    expect(dateToDateKey(now)).toBe('2026-12-24');
    expect(dateToTimeHHmm(now)).toBe('18:30');
  });

  it('builds picker value from edit state', () => {
    const value = pickerValueFromState(current, now);
    expect(dateToDateKey(value)).toBe('2026-12-20');
    expect(dateToTimeHHmm(value)).toBe('12:15');
  });

  it('falls back to now for invalid state', () => {
    const value = pickerValueFromState({ dateKey: 'bad', timeText: 'x' }, now);
    expect(dateToDateKey(value)).toBe('2026-12-24');
  });

  it('confirm date updates dateKey only', () => {
    const next = applyPickerConfirm('date', new Date(2026, 10, 3, 9, 0), current, now);
    expect(next).toEqual({ dateKey: '2026-11-03', timeText: '12:15' });
  });

  it('confirm future date clamps to today', () => {
    const next = applyPickerConfirm('date', new Date(2027, 0, 1), current, now);
    expect(next?.dateKey).toBe('2026-12-24');
  });

  it('confirm time updates timeText only', () => {
    const next = applyPickerConfirm('time', new Date(2026, 11, 20, 7, 5), current, now);
    expect(next).toEqual({ dateKey: '2026-12-20', timeText: '07:05' });
  });

  it('confirm future time today clamps to now', () => {
    const today = { dateKey: '2026-12-24', timeText: '12:00' };
    const next = applyPickerConfirm('time', new Date(2026, 11, 24, 23, 59), today, now);
    expect(next?.timeText).toBe('18:30');
  });

  it('cancel (no value) changes nothing', () => {
    expect(applyPickerConfirm('date', undefined, current, now)).toBeNull();
    expect(applyPickerConfirm('time', undefined, current, now)).toBeNull();
  });

  it('android dismissed event cancels, set confirms', () => {
    expect(
      applyAndroidPickerEvent('date', 'dismissed', new Date(2026, 10, 3), current, now),
    ).toBeNull();
    expect(
      applyAndroidPickerEvent('date', 'set', new Date(2026, 10, 3), current, now),
    ).toEqual({ dateKey: '2026-11-03', timeText: '12:15' });
  });

  it('maximum date is end of today; time max only when dated today', () => {
    const maxDate = pickerMaximumDate('date', current, now);
    expect(maxDate && dateToDateKey(maxDate)).toBe('2026-12-24');
    expect(pickerMaximumDate('time', current, now)).toBeUndefined();
    expect(
      pickerMaximumDate('time', { dateKey: '2026-12-24', timeText: '12:00' }, now),
    ).toEqual(now);
  });

  it('formats 12-hour display with AM/PM marker per locale', () => {
    expect(formatTime12Hour('00:05', 'zh-TW')).toBe('上午 12:05');
    expect(formatTime12Hour('11:59', 'zh-TW')).toBe('上午 11:59');
    expect(formatTime12Hour('12:00', 'zh-TW')).toBe('下午 12:00');
    expect(formatTime12Hour('18:30', 'zh-TW')).toBe('下午 6:30');
    expect(formatTime12Hour('18:30', 'en')).toBe('6:30 PM');
    expect(formatTime12Hour('00:05', 'en')).toBe('12:05 AM');
    expect(formatTime12Hour('bad', 'zh-TW')).toBe('bad');
  });

  it('pins time wheel locale to en-US (AM/PM only), date keeps app locale', () => {
    // zh locales make iOS show several day periods （凌晨/清晨/中午/晚上）;
    // en-US has exactly AM/PM, so the wheel has two segments only.
    expect(pickerLocale('time', 'zh-TW')).toBe('en-US');
    expect(pickerLocale('time', 'en')).toBe('en-US');
    expect(pickerLocale('date', 'zh-TW')).toBe('zh-TW');
    expect(pickerLocale('date', 'en')).toBe('en');
  });
});

