export interface DailyCalorieSummary {
  dateKey: string;
  totalCalories: number;
  mealCount: number;
}

export type TodayStreakStatus = 'on_target' | 'over' | 'under_or_empty';

export interface CalculateStreakInput {
  dailySummaries: ReadonlyArray<DailyCalorieSummary>;
  targetCalories: number;
  todayDateKey: string;
}

export interface StreakResult {
  currentStreak: number;
  longestStreak: number;
  todayStatus: TodayStreakStatus;
  compliantDates: string[];
}

const MS_PER_DAY = 86_400_000;
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDateKeyUtcMs(dateKey: string): number {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid dateKey format: ${dateKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

function formatUtcMsToDateKey(utcMs: number): string {
  const d = new Date(utcMs);
  const year = String(d.getUTCFullYear()).padStart(4, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const utcMs = parseDateKeyUtcMs(dateKey);
  return formatUtcMsToDateKey(utcMs + deltaDays * MS_PER_DAY);
}

export function isCompliantDay(
  summary: Pick<DailyCalorieSummary, 'totalCalories' | 'mealCount'> | undefined,
  targetCalories: number
): boolean {
  if (!summary || targetCalories <= 0 || summary.mealCount < 1) {
    return false;
  }
  const minCalories = (targetCalories * 70) / 100;
  const maxCalories = (targetCalories * 110) / 100;
  return summary.totalCalories >= minCalories && summary.totalCalories <= maxCalories;
}

export function calculateStreak(input: CalculateStreakInput): StreakResult {
  const { dailySummaries, targetCalories, todayDateKey } = input;
  // Validate todayDateKey early
  parseDateKeyUtcMs(todayDateKey);

  if (targetCalories <= 0) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      todayStatus: 'under_or_empty',
      compliantDates: [],
    };
  }

  const byDate = new Map<string, DailyCalorieSummary>();
  for (const row of dailySummaries) {
    const existing = byDate.get(row.dateKey);
    if (existing) {
      existing.totalCalories += row.totalCalories;
      existing.mealCount += row.mealCount;
    } else {
      byDate.set(row.dateKey, {
        dateKey: row.dateKey,
        totalCalories: row.totalCalories,
        mealCount: row.mealCount,
      });
    }
  }

  const maxCalories = (targetCalories * 110) / 100;
  const todaySummary = byDate.get(todayDateKey);
  const todayCompliant = isCompliantDay(todaySummary, targetCalories);

  let todayStatus: TodayStreakStatus;
  if (todayCompliant) {
    todayStatus = 'on_target';
  } else if (
    todaySummary &&
    todaySummary.mealCount >= 1 &&
    todaySummary.totalCalories > maxCalories
  ) {
    todayStatus = 'over';
  } else {
    todayStatus = 'under_or_empty';
  }

  const compliantDates: string[] = [];
  for (const [dateKey, summary] of byDate.entries()) {
    if (isCompliantDay(summary, targetCalories)) {
      compliantDates.push(dateKey);
    }
  }
  compliantDates.sort();

  const compliantSet = new Set(compliantDates);

  let currentStreak = 0;
  let cursor = todayCompliant ? todayDateKey : shiftDateKey(todayDateKey, -1);
  while (compliantSet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftDateKey(cursor, -1);
  }

  let longestStreak = 0;
  let running = 0;
  let prevUtcMs: number | null = null;
  for (const dateKey of compliantDates) {
    const utcMs = parseDateKeyUtcMs(dateKey);
    if (prevUtcMs !== null && utcMs - prevUtcMs === MS_PER_DAY) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > longestStreak) {
      longestStreak = running;
    }
    prevUtcMs = utcMs;
  }

  return {
    currentStreak,
    longestStreak,
    todayStatus,
    compliantDates,
  };
}
