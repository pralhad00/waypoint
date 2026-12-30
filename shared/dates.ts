import type { ISODate, ISOTimestamp } from './types';

/** Returns today's local date as "YYYY-MM-DD" */
export function todayISO(): ISODate {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Local "YYYY-MM-DD" date of an ISO timestamp (completedAt is stored in UTC) */
export function localDateFromTimestamp(timestamp: ISOTimestamp): ISODate {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Adds n days to an ISODate, returns new ISODate */
export function addDays(date: ISODate, n: number): ISODate {
  const [year, month, day] = date.split('-').map(Number);
  const dt = new Date(year, month - 1, day + n);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns number of days in [start, end] inclusive */
export function studyDaysInRange(start: ISODate, end: ISODate): number {
  if (start > end) return 0;
  let count = 0;
  let current = start;
  while (current <= end) {
    count++;
    current = addDays(current, 1);
  }
  return count;
}