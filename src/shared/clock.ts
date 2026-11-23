/** Injectable clock so time-based rules (RN-05, cache TTL) are deterministic in tests. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

/**
 * Returns the calendar day (YYYY-MM-DD) of `date` in the given IANA time zone.
 * Used by RN-05 to decide whether two edits happened on the "same day".
 */
export function calendarDay(date: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Adds one day to a YYYY-MM-DD string (calendar arithmetic, time-zone independent). */
export function nextCalendarDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10);
}
