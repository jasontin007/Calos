import { describe, expect, it } from 'vitest';
import {
  applyAndroidPickerEvent,
  applyPickerConfirm,
  clampDraftToMaximum,
  dateFromTimeWheel,
  dateToDateKey,
  dateToTimeHHmm,
  dayPeriodLabels,
  formatTime12Hour,
  pickerLocale,
  pickerMaximumDate,
  pickerValueFromState,
  timeWheelFromDate,
  wheelHour24,
  wheelIndexFromOffset,
  wheelOffsetForIndex,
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

  it('native date picker follows app locale (time wheel is custom)', () => {
    expect(pickerLocale('date', 'zh-TW')).toBe('zh-TW');
    expect(pickerLocale('date', 'en')).toBe('en');
  });

  it('day-period column has exactly 上午/下午 in zh, AM/PM otherwise', () => {
    expect(dayPeriodLabels('zh-TW')).toEqual(['上午', '下午']);
    expect(dayPeriodLabels('en')).toEqual(['AM', 'PM']);
  });

  it('converts wheel 12-hour to 24-hour （上午12=00, 下午12=12)', () => {
    expect(wheelHour24('am', 12)).toBe(0);
    expect(wheelHour24('am', 1)).toBe(1);
    expect(wheelHour24('am', 11)).toBe(11);
    expect(wheelHour24('pm', 12)).toBe(12);
    expect(wheelHour24('pm', 1)).toBe(13);
    expect(wheelHour24('pm', 6)).toBe(18);
    expect(wheelHour24('pm', 11)).toBe(23);
  });

  it('wheel draft round-trips through Date keeping the calendar day', () => {
    const base = new Date(2026, 11, 20, 18, 30);
    expect(timeWheelFromDate(base)).toEqual({ period: 'pm', hour12: 6, minute: 30 });
    expect(timeWheelFromDate(new Date(2026, 11, 20, 0, 5))).toEqual({
      period: 'am',
      hour12: 12,
      minute: 5,
    });
    expect(timeWheelFromDate(new Date(2026, 11, 20, 12, 0))).toEqual({
      period: 'pm',
      hour12: 12,
      minute: 0,
    });
    const confirmed = dateFromTimeWheel(base, { period: 'am', hour12: 12, minute: 5 });
    expect(dateToDateKey(confirmed)).toBe('2026-12-20');
    expect(dateToTimeHHmm(confirmed)).toBe('00:05');
    expect(
      dateToTimeHHmm(dateFromTimeWheel(base, { period: 'pm', hour12: 12, minute: 0 })),
    ).toBe('12:00');
  });

  it('confirming a wheel draft updates time; cancel leaves state untouched', () => {
    const base = pickerValueFromState(current, now);
    const draft = dateFromTimeWheel(base, { period: 'pm', hour12: 6, minute: 45 });
    expect(applyPickerConfirm('time', draft, current, now)).toEqual({
      dateKey: '2026-12-20',
      timeText: '18:45',
    });
    // Cancel never calls confirm; a missing value changes nothing.
    expect(applyPickerConfirm('time', undefined, current, now)).toBeNull();
  });

  it('wheel confirm today clamps future time back to now', () => {
    const today = { dateKey: '2026-12-24', timeText: '12:00' };
    const base = pickerValueFromState(today, now);
    const draft = dateFromTimeWheel(base, { period: 'pm', hour12: 11, minute: 59 });
    const clamped = clampDraftToMaximum(
      draft,
      pickerMaximumDate('time', today, now),
    );
    expect(dateToTimeHHmm(clamped)).toBe('18:30');
    expect(applyPickerConfirm('time', clamped, today, now)?.timeText).toBe('18:30');
    // Past dates have no maximum, draft passes through.
    expect(clampDraftToMaximum(draft, undefined)).toBe(draft);
  });

  it('wheel scroll offset maps to nearest row index, clamped', () => {
    expect(wheelOffsetForIndex(0, 40)).toBe(0);
    expect(wheelOffsetForIndex(30, 40)).toBe(1200);
    expect(wheelIndexFromOffset(0, 40, 60)).toBe(0);
    expect(wheelIndexFromOffset(19, 40, 60)).toBe(0);
    expect(wheelIndexFromOffset(21, 40, 60)).toBe(1);
    expect(wheelIndexFromOffset(-80, 40, 2)).toBe(0);
    expect(wheelIndexFromOffset(9999, 40, 2)).toBe(1);
    expect(wheelIndexFromOffset(1200, 40, 60)).toBe(30);
  });
});

