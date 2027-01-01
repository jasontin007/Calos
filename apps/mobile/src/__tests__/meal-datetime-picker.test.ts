import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyAndroidPickerEvent,
  applyPickerConfirm,
  calendarDraftToDate,
  clampDateKeyToToday,
  clampDraftToMaximum,
  dateToDateKey,
  dateToTimeHHmm,
  formatTime12Hour,
  isFutureMealDateTime,
  isValidTimeHHmm,
  parseTimeMinutes,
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

  it('native time wheel pins en-US for AM/PM; calendar follows app locale', () => {
    expect(pickerLocale('time', 'zh-TW')).toBe('en-US');
    expect(pickerLocale('time', 'en')).toBe('en-US');
    expect(pickerLocale('date', 'zh-TW')).toBe('zh-TW');
    expect(pickerLocale('date', 'en')).toBe('en');
  });

  it('native time confirm today clamps future time back to now', () => {
    const today = { dateKey: '2026-12-24', timeText: '12:00' };
    const draft = new Date(2026, 11, 24, 23, 59);
    const clamped = clampDraftToMaximum(
      draft,
      pickerMaximumDate('time', today, now),
    );
    expect(dateToTimeHHmm(clamped)).toBe('18:30');
    expect(applyPickerConfirm('time', clamped, today, now)?.timeText).toBe('18:30');
    // Past dates have no maximum, draft passes through.
    expect(clampDraftToMaximum(draft, undefined)).toBe(draft);
  });
});


describe('custom calendar date picker', () => {




  it('calendar draft confirm keeps meal time when not future and clamps future day+time to now', () => {
    const base = new Date(2026, 11, 20, 21, 15);
    const picked = calendarDraftToDate('2026-12-19', base, now);
    expect(dateToDateKey(picked)).toBe('2026-12-19');
    expect(dateToTimeHHmm(picked)).toBe('21:15');
    expect(
      applyPickerConfirm('date', picked, { dateKey: '2026-12-20', timeText: '21:15' }, now),
    ).toEqual({ dateKey: '2026-12-19', timeText: '21:15' });
    const clamped = calendarDraftToDate('2026-12-31', base, now);
    expect(dateToDateKey(clamped)).toBe('2026-12-24');
    expect(dateToTimeHHmm(clamped)).toBe('18:30');
  });

  it('prevents future meal datetime when moving an earlier day with later time onto today (Round-1 repro)', () => {
    const morningNow = new Date(2026, 11, 31, 7, 11, 0, 0);
    const prevMeal = { dateKey: '2026-12-30', timeText: '16:42' };

    expect(
      applyPickerConfirm('date', new Date(2026, 11, 31, 16, 42), prevMeal, morningNow),
    ).toEqual({ dateKey: '2026-12-31', timeText: '07:11' });

    expect(
      applyPickerConfirm('time', new Date(2026, 11, 31, 16, 42), { dateKey: '2027-01-01', timeText: '07:00' }, morningNow),
    ).toEqual({ dateKey: '2026-12-31', timeText: '07:11' });

    expect(isValidTimeHHmm('7:11')).toBe(true);
    expect(isValidTimeHHmm('24:00')).toBe(false);
    expect(parseTimeMinutes('7:12')).toBe(432);
    expect(isFutureMealDateTime({ dateKey: '2026-12-30', timeText: '23:59' }, morningNow)).toBe(false);
    expect(isFutureMealDateTime({ dateKey: '2026-12-31', timeText: '07:10' }, morningNow)).toBe(false);
    expect(isFutureMealDateTime({ dateKey: '2026-12-31', timeText: '07:11' }, morningNow)).toBe(false);
    expect(isFutureMealDateTime({ dateKey: '2026-12-31', timeText: '07:12' }, morningNow)).toBe(true);
    expect(isFutureMealDateTime({ dateKey: '2026-12-31', timeText: '7:12' }, morningNow)).toBe(true);
    expect(isFutureMealDateTime({ dateKey: '2027-01-01', timeText: '00:00' }, morningNow)).toBe(true);

    expect(clampDateKeyToToday('2027-01-01', morningNow)).toBe('2026-12-31');
    expect(clampDateKeyToToday('2026-12-31', morningNow)).toBe('2026-12-31');
    expect(clampDateKeyToToday('2026-12-25', morningNow)).toBe('2026-12-25');
    expect(clampDateKeyToToday('invalid', morningNow)).toBe('2026-12-31');
  });
});

describe('meal datetime picker modal presentation', () => {
  it('fades in as a centered card, never slides up from the bottom', () => {
    const source = readFileSync(
      new URL('../components/MealDateTimePicker.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain('animationType="fade"');
    expect(source).toContain('presentationStyle="overFullScreen"');
    expect(source).not.toContain('animationType="slide"');
    expect(source).toContain("justifyContent: 'center'");
    expect(source).not.toContain("justifyContent: 'flex-end'");
  });

  it('uses native inline calendar for date and native AM/PM spinner for time with v9 listeners', () => {
    const source = readFileSync(
      new URL('../components/MealDateTimePicker.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain("mode === 'date' ? 'inline' : 'spinner'");
    expect(source).toContain('pickerLocale(mode, locale)');
    expect(source).toContain('maximumDate={maximumDate}');
    expect(source).toContain('onValueChange=');
    expect(source).toContain('onDismiss={onCancel}');
    const dateTimePickerBlocks = source.match(/<DateTimePicker[\s\S]*?\/>/g) ?? [];
    expect(dateTimePickerBlocks.length).toBeGreaterThanOrEqual(2);
    for (const block of dateTimePickerBlocks) {
      expect(block).not.toContain('onChange=');
    }
    expect(pickerLocale('date', 'zh-TW')).toBe('zh-TW');
    expect(pickerLocale('time', 'zh-TW')).toBe('en-US');
  });
});

describe('review screen date/time picker', () => {
  it('uses the same MealDateTimePicker as meal detail, no text/stepper entry', () => {
    const source = readFileSync(
      new URL('../app/review.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain('<MealDateTimePicker');
    expect(source).toContain("setPickerMode('date')");
    expect(source).toContain("setPickerMode('time')");
    expect(source).toContain('applyPickerConfirm(pickerMode, selected');
    expect(source).toContain('pickerMaximumDate(pickerMode');
    expect(source).toContain('formatTime12Hour(timeText, locale)');
    // Old free-text date/time entry and steppers are gone.
    expect(source).not.toContain('shiftDateKey');
    expect(source).not.toContain('shiftTimeHHmm');
    expect(source).not.toContain('placeholder="YYYY-MM-DD"');
    expect(source).not.toContain('placeholder="HH:mm"');
  });

  it('confirmed review date/time flows into save state unchanged', () => {
    // Review save reads dateKey/timeText state; picker confirm is the only
    // writer now, and it must keep the untouched field intact.
    const start = { dateKey: '2026-12-24', timeText: '18:30' };
    const afterDate = applyPickerConfirm(
      'date',
      new Date(2026, 11, 20, 18, 30),
      start,
      now,
    );
    expect(afterDate).toEqual({ dateKey: '2026-12-20', timeText: '18:30' });
    const afterTime = applyPickerConfirm(
      'time',
      new Date(2026, 11, 20, 21, 15),
      afterDate ?? start,
      now,
    );
    expect(afterTime).toEqual({ dateKey: '2026-12-20', timeText: '21:15' });
  });
});
