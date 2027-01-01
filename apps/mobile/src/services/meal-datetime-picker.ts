export type MealPickerMode = 'date' | 'time';

export interface MealDateTimeState {
  dateKey: string;
  timeText: string;
}

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;

export function isValidDateKey(dateKey: string): boolean {
  const match = DATE_KEY_RE.exec(dateKey.trim());
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

export function dateToDateKey(date: Date): string {
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function dateToTimeHHmm(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isValidTimeHHmm(timeText: string): boolean {
  const match = TIME_RE.exec(timeText.trim());
  if (!match) return false;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function parseTimeMinutes(timeText: string): number | null {
  const match = TIME_RE.exec(timeText.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function clampDateKeyToToday(dateKey: string, now: Date = new Date()): string {
  const trimmed = dateKey.trim();
  const todayKey = dateToDateKey(now);
  if (!isValidDateKey(trimmed)) {
    return todayKey;
  }
  return trimmed > todayKey ? todayKey : trimmed;
}

export function isFutureMealDateTime(
  state: MealDateTimeState,
  now: Date = new Date(),
): boolean {
  const dateKey = state.dateKey.trim();
  const timeMinutes = parseTimeMinutes(state.timeText);
  if (!isValidDateKey(dateKey) || timeMinutes === null) {
    return false;
  }
  const todayKey = dateToDateKey(now);
  if (dateKey > todayKey) {
    return true;
  }
  if (dateKey < todayKey) {
    return false;
  }
  return timeMinutes > now.getHours() * 60 + now.getMinutes();
}

/** Build the Date handed to the picker from the current edit state. */
export function pickerValueFromState(
  state: MealDateTimeState,
  now: Date = new Date(),
): Date {
  const dateMatch = DATE_KEY_RE.exec(state.dateKey.trim());
  const timeMatch = TIME_RE.exec(state.timeText.trim());
  const year = dateMatch ? Number(dateMatch[1]) : now.getFullYear();
  const month = dateMatch ? Number(dateMatch[2]) - 1 : now.getMonth();
  const day = dateMatch ? Number(dateMatch[3]) : now.getDate();
  const hours = timeMatch ? Number(timeMatch[1]) : now.getHours();
  const minutes = timeMatch ? Number(timeMatch[2]) : now.getMinutes();
  const value = new Date(year, month, day, hours, minutes, 0, 0);
  return Number.isNaN(value.getTime()) ? now : value;
}

/**
 * Latest selectable moment: meals are records, so no future date; when the
 * meal is dated today the time wheel also stops at now.
 */
export function pickerMaximumDate(
  mode: MealPickerMode,
  state: MealDateTimeState,
  now: Date = new Date(),
): Date | undefined {
  if (mode === 'date') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  }
  return state.dateKey.trim() === dateToDateKey(now) ? now : undefined;
}

/**
 * Apply a confirmed picker value. Returns the next edit state, or null when
 * nothing should change (dismissed/cancelled, or no value supplied).
 * Future dates are clamped back to today, and a time later than now on a
 * meal dated today is clamped back to now.
 */
export function applyPickerConfirm(
  mode: MealPickerMode,
  selected: Date | undefined,
  current: MealDateTimeState,
  now: Date = new Date(),
): MealDateTimeState | null {
  if (!selected || Number.isNaN(selected.getTime())) {
    return null;
  }
  const todayKey = dateToDateKey(now);
  const nowTime = dateToTimeHHmm(now);
  if (mode === 'date') {
    const pickedKey = dateToDateKey(selected);
    const nextDateKey = pickedKey > todayKey ? todayKey : pickedKey;
    const nextTimeText = isFutureMealDateTime(
      { dateKey: nextDateKey, timeText: current.timeText },
      now,
    )
      ? nowTime
      : current.timeText;
    return {
      dateKey: nextDateKey,
      timeText: nextTimeText,
    };
  }
  let timeText = dateToTimeHHmm(selected);
  const safeDateKey = current.dateKey.trim() > todayKey ? todayKey : current.dateKey;
  if (isFutureMealDateTime({ dateKey: safeDateKey, timeText }, now)) {
    timeText = nowTime;
  }
  return { dateKey: safeDateKey, timeText };
}

/** Android native dialog result: 'set' confirms, anything else cancels. */
export function applyAndroidPickerEvent(
  mode: MealPickerMode,
  eventType: string,
  selected: Date | undefined,
  current: MealDateTimeState,
  now: Date = new Date(),
): MealDateTimeState | null {
  if (eventType !== 'set') {
    return null;
  }
  return applyPickerConfirm(mode, selected, current, now);
}

/**
 * Locale handed to the native time picker. The native iOS spinner is used
 * with AM/PM (is24Hour=false), so time mode pins en-US: zh locales would
 * split the day into several periods （凌晨/清晨/上午/中午/下午/晚上）.
 * Date mode is the native inline calendar, following the app language.
 */
export function pickerLocale(mode: MealPickerMode, appLocale: string): string {
  return mode === 'time' ? 'en-US' : appLocale;
}

/** Clamp a confirmed draft to the maximum selectable moment, if any. */
export function clampDraftToMaximum(draft: Date, maximumDate?: Date): Date {
  if (maximumDate && draft.getTime() > maximumDate.getTime()) {
    return new Date(maximumDate.getTime());
  }
  return draft;
}

/**
 * Display an internal HH:mm time in 12-hour form with AM/PM marker:
 * zh locales "下午 6:30", others "6:30 PM". Invalid input passes through.
 */
export function formatTime12Hour(timeHHmm: string, locale: string): string {
  const match = TIME_RE.exec(timeHHmm.trim());
  if (!match) return timeHHmm;
  const hours24 = Number(match[1]);
  const minutes = match[2];
  if (hours24 > 23) return timeHHmm;
  const isPm = hours24 >= 12;
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  if (locale.toLowerCase().startsWith('zh')) {
    return `${isPm ? '下午' : '上午'} ${hours12}:${minutes}`;
  }
  return `${hours12}:${minutes} ${isPm ? 'PM' : 'AM'}`;
}

/**
 * Combine a calendar draft day with the base moment's time of day, so
 * confirming the date picker never touches the meal time. Future days
 * clamp back to today.
 */
export function calendarDraftToDate(
  dateKey: string,
  base: Date,
  now: Date = new Date(),
): Date {
  const picked = pickerValueFromState(
    { dateKey, timeText: dateToTimeHHmm(base) },
    now,
  );
  const todayKey = dateToDateKey(now);
  const clampedDayDate =
    dateToDateKey(picked) > todayKey
      ? pickerValueFromState(
          { dateKey: todayKey, timeText: dateToTimeHHmm(base) },
          now,
        )
      : picked;
  if (
    isFutureMealDateTime(
      {
        dateKey: dateToDateKey(clampedDayDate),
        timeText: dateToTimeHHmm(clampedDayDate),
      },
      now,
    )
  ) {
    return new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      now.getHours(),
      now.getMinutes(),
      0,
      0,
    );
  }
  return clampedDayDate;
}
