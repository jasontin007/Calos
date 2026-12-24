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

/** Build the Date handed to the native picker from the current edit state. */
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
 * Future dates are clamped back to today.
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
  if (mode === 'date') {
    const pickedKey = dateToDateKey(selected);
    const todayKey = dateToDateKey(now);
    return {
      dateKey: pickedKey > todayKey ? todayKey : pickedKey,
      timeText: current.timeText,
    };
  }
  let timeText = dateToTimeHHmm(selected);
  if (current.dateKey.trim() === dateToDateKey(now) && timeText > dateToTimeHHmm(now)) {
    timeText = dateToTimeHHmm(now);
  }
  return { dateKey: current.dateKey, timeText };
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
 * Locale handed to the native date picker: follows the app language so the
 * calendar stays localised. Time mode no longer uses the native picker —
 * zh locales give iOS several day-period segments （凌晨/清晨/上午/中午/
 * 下午/晚上） and en-US shows AM/PM, so the time wheel is custom-built to
 * show exactly 上午/下午 (see TimeWheelValue below).
 */
export function pickerLocale(mode: MealPickerMode, appLocale: string): string {
  void mode;
  return appLocale;
}

export type DayPeriod = 'am' | 'pm';

/** Draft value of the custom three-column time wheel. */
export interface TimeWheelValue {
  period: DayPeriod;
  /** 1–12 */
  hour12: number;
  /** 0–59 */
  minute: number;
}

/** Day-period column labels: zh 上午/下午， others AM/PM. Exactly two. */
export function dayPeriodLabels(locale: string): [string, string] {
  return locale.toLowerCase().startsWith('zh') ? ['上午', '下午'] : ['AM', 'PM'];
}

/** 12-hour wheel hour to 24-hour: 上午12→0, 下午12→12, 下午6→18. */
export function wheelHour24(period: DayPeriod, hour12: number): number {
  const h = ((Math.trunc(hour12) - 1) % 12 + 12) % 12 + 1;
  if (period === 'am') return h === 12 ? 0 : h;
  return h === 12 ? 12 : h + 12;
}

export function timeWheelFromDate(date: Date): TimeWheelValue {
  const hours24 = date.getHours();
  return {
    period: hours24 >= 12 ? 'pm' : 'am',
    hour12: hours24 % 12 === 0 ? 12 : hours24 % 12,
    minute: date.getMinutes(),
  };
}

/** Apply a wheel draft onto the base date, keeping its calendar day. */
export function dateFromTimeWheel(base: Date, wheel: TimeWheelValue): Date {
  const minute = Math.min(59, Math.max(0, Math.trunc(wheel.minute)));
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    wheelHour24(wheel.period, wheel.hour12),
    minute,
    0,
    0,
  );
}

/** Clamp a confirmed draft to the maximum selectable moment, if any. */
export function clampDraftToMaximum(draft: Date, maximumDate?: Date): Date {
  if (maximumDate && draft.getTime() > maximumDate.getTime()) {
    return new Date(maximumDate.getTime());
  }
  return draft;
}

/** Scroll offset that centres wheel row `index`. */
export function wheelOffsetForIndex(index: number, itemHeight: number): number {
  return index * itemHeight;
}

/** Nearest wheel row index for a scroll offset, clamped to the column. */
export function wheelIndexFromOffset(
  offset: number,
  itemHeight: number,
  count: number,
): number {
  if (count <= 0 || itemHeight <= 0) return 0;
  const index = Math.round(offset / itemHeight);
  return Math.min(count - 1, Math.max(0, index));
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

/** One cell of the custom mini calendar; null cells pad the first week. */
export interface CalendarCell {
  day: number;
  dateKey: string;
  isToday: boolean;
  isSelected: boolean;
  /** Future days are disabled: meals are records, not plans. */
  disabled: boolean;
}

/**
 * Build the grid for one month (Sunday-first weeks). Leading nulls align
 * the 1st under its weekday; no trailing padding (rows wrap naturally).
 */
export function buildCalendarMonth(
  year: number,
  monthIndex: number,
  selectedDateKey: string,
  now: Date = new Date(),
): (CalendarCell | null)[] {
  const first = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const todayKey = dateToDateKey(now);
  const cells: (CalendarCell | null)[] = Array.from(
    { length: first.getDay() },
    () => null,
  );
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = dateToDateKey(new Date(year, monthIndex, day));
    cells.push({
      day,
      dateKey,
      isToday: dateKey === todayKey,
      isSelected: dateKey === selectedDateKey,
      disabled: dateKey > todayKey,
    });
  }
  return cells;
}

/** Shift a (year, monthIndex) pair by whole months, wrapping years. */
export function shiftMonth(
  year: number,
  monthIndex: number,
  delta: number,
): { year: number; monthIndex: number } {
  const total = year * 12 + monthIndex + delta;
  return { year: Math.floor(total / 12), monthIndex: ((total % 12) + 12) % 12 };
}

/** Next-month arrow is disabled once the calendar shows the current month. */
export function canGoNextMonth(
  year: number,
  monthIndex: number,
  now: Date = new Date(),
): boolean {
  return year * 12 + monthIndex < now.getFullYear() * 12 + now.getMonth();
}

/** Calendar header: zh "2026年12月", others "December 2026". */
export function formatMonthTitle(
  year: number,
  monthIndex: number,
  locale: string,
): string {
  if (locale.toLowerCase().startsWith('zh')) {
    return `${year}年${monthIndex + 1}月`;
  }
  return new Date(year, monthIndex, 1).toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
  });
}

/** Sunday-first weekday header labels. */
export function weekdayLabels(locale: string): string[] {
  return locale.toLowerCase().startsWith('zh')
    ? ['日', '一', '二', '三', '四', '五', '六']
    : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
}

/**
 * Combine the sheet draft (picked day + wheel time) into the confirmed
 * moment, clamped so a meal dated today cannot be saved in the future.
 */
export function sheetDraftToDate(
  dateKey: string,
  wheel: TimeWheelValue,
  now: Date = new Date(),
): Date {
  const base = pickerValueFromState({ dateKey, timeText: '00:00' }, now);
  return clampDraftToMaximum(dateFromTimeWheel(base, wheel), now);
}

/** Whether the sheet draft differs from the value it opened with. */
export function sheetDraftChanged(
  initial: Date,
  dateKey: string,
  wheel: TimeWheelValue,
): boolean {
  return (
    dateKey !== dateToDateKey(initial) ||
    dateToTimeHHmm(dateFromTimeWheel(initial, wheel)) !== dateToTimeHHmm(initial)
  );
}
