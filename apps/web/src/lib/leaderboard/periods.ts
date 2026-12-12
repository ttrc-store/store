export interface MonthlyPeriodBounds {
  periodKey: string; // e.g. "2026-12"
  year: number;
  month: number; // 1..12
  label: string; // e.g. "December 2026"
  shortLabel: string; // e.g. "Dec 2026"
  periodStart: Date;
  periodEnd: Date;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Computes canonical IST (UTC+05:30) start & end Date bounds for a calendar month.
 */
export function getPeriodBoundsForMonth(year: number, month: number): MonthlyPeriodBounds {
  const safeMonth = Math.min(12, Math.max(1, month));
  const paddedMonth = String(safeMonth).padStart(2, '0');
  const periodKey = `${year}-${paddedMonth}`;

  // Midnight IST on day 1 of (year, safeMonth)
  const utcStartMs = Date.UTC(year, safeMonth - 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  // Next month midnight IST minus 1ms
  const nextMonthUtcMs = Date.UTC(year, safeMonth, 1, 0, 0, 0, 0) - IST_OFFSET_MS;

  return {
    periodKey,
    year,
    month: safeMonth,
    label: `${MONTH_NAMES[safeMonth - 1]} ${year}`,
    shortLabel: `${SHORT_MONTH_NAMES[safeMonth - 1]} ${year}`,
    periodStart: new Date(utcStartMs),
    periodEnd: new Date(nextMonthUtcMs - 1),
  };
}

/**
 * Returns the active IST calendar month bounds for a reference timestamp (default: now).
 */
export function getCurrentIstMonthBounds(now: Date = new Date()): MonthlyPeriodBounds {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  return getPeriodBoundsForMonth(istNow.getUTCFullYear(), istNow.getUTCMonth() + 1);
}

/**
 * Parses `YYYY-MM` period keys safely; returns null if invalid.
 */
export function parsePeriodKey(key: string): MonthlyPeriodBounds | null {
  const match = /^(\d{4})-(\d{2})$/.exec((key || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return null;
  }
  return getPeriodBoundsForMonth(year, month);
}

/**
 * Formats any Date (such as a stored `period_start`) into its canonical IST `MonthlyPeriodBounds`.
 */
export function getPeriodBoundsFromStartDate(periodStart: Date): MonthlyPeriodBounds {
  const istDate = new Date(periodStart.getTime() + IST_OFFSET_MS);
  return getPeriodBoundsForMonth(istDate.getUTCFullYear(), istDate.getUTCMonth() + 1);
}

/**
 * Lists recent IST calendar months (current month first, going backwards `count` months).
 */
export function getRecentMonthlyPeriods(count: number = 12, now: Date = new Date()): MonthlyPeriodBounds[] {
  const current = getCurrentIstMonthBounds(now);
  const list: MonthlyPeriodBounds[] = [];
  let y = current.year;
  let m = current.month;

  for (let i = 0; i < count; i++) {
    list.push(getPeriodBoundsForMonth(y, m));
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
  }
  return list;
}

