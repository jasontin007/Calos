/**
 * Pure display helpers for the Settings status card (UX Quick Wins #5):
 * relative last-backup time and today's AI quota reset time.
 * Returning descriptors instead of strings keeps i18n in the screen
 * and makes the day-boundary logic unit-testable.
 */

/** Remaining quota at or below this is shown in the warning colour. */
export const QUOTA_LOW_THRESHOLD = 5;

export function isQuotaLow(remaining: number): boolean {
  return remaining <= QUOTA_LOW_THRESHOLD;
}

export type BackupRelative =
  | { kind: 'never' }
  | { kind: 'today'; time: string }
  | { kind: 'yesterday'; time: string }
  | { kind: 'daysAgo'; days: number; time: string }
  | { kind: 'date'; date: string; time: string };

export type QuotaResetRelative =
  | { kind: 'today'; time: string }
  | { kind: 'tomorrow'; time: string }
  | { kind: 'date'; date: string; time: string };

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatLocalTime(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/**
 * Whole local calendar days from `from` to `to` (positive when `to` is
 * on a later local date). Computed via UTC midnights of the local
 * year/month/day so DST transitions cannot skew the result.
 */
function localDayDiff(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

function parseValidDate(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Describe the stored `last_backup_at` value relative to `now`.
 * Missing or unparseable values are treated as never backed up so the
 * card prompts for a backup instead of showing a bogus date.
 */
export function describeBackupRelative(
  lastBackupAt: string | null | undefined,
  now: Date = new Date()
): BackupRelative {
  const backupDate = parseValidDate(lastBackupAt);
  if (!backupDate) {
    return { kind: 'never' };
  }
  const time = formatLocalTime(backupDate);
  const daysAgo = localDayDiff(backupDate, now);
  if (daysAgo === 0) {
    return { kind: 'today', time };
  }
  if (daysAgo === 1) {
    return { kind: 'yesterday', time };
  }
  if (daysAgo >= 2 && daysAgo <= 6) {
    return { kind: 'daysAgo', days: daysAgo, time };
  }
  // Older than a week, or a future timestamp (clock skew): plain date.
  return { kind: 'date', date: formatLocalDate(backupDate), time };
}

/**
 * Describe the quota `resetAt` instant (ISO string from the API, next
 * UTC midnight) in local time. Returns null when unparseable so the
 * card can simply omit the reset line.
 */
export function describeQuotaReset(
  resetAt: string | null | undefined,
  now: Date = new Date()
): QuotaResetRelative | null {
  const resetDate = parseValidDate(resetAt);
  if (!resetDate) {
    return null;
  }
  const time = formatLocalTime(resetDate);
  const daysAhead = localDayDiff(now, resetDate);
  if (daysAhead === 0) {
    return { kind: 'today', time };
  }
  if (daysAhead === 1) {
    return { kind: 'tomorrow', time };
  }
  return { kind: 'date', date: formatLocalDate(resetDate), time };
}
