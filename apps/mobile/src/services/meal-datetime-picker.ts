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
