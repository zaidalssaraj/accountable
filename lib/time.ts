// Everything runs on America/Chicago calendar days. Dates are "YYYY-MM-DD" strings.
export const TZ = "America/Chicago";
export const GYM_GOAL = 4;

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" });

export function chicagoDay(d: Date = new Date()): string {
  return dayFmt.format(d);
}

export function chicagoHour(d: Date = new Date()): number {
  return Number(hourFmt.format(d));
}

export function addDays(ymd: string, n: number): string {
  const d = new Date(ymd + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 0 = Monday ... 6 = Sunday */
export function weekdayIndex(ymd: string): number {
  return (new Date(ymd + "T00:00:00Z").getUTCDay() + 6) % 7;
}

export function weekStart(ymd: string): string {
  return addDays(ymd, -weekdayIndex(ymd));
}

export function weekDays(ymd: string): string[] {
  const start = weekStart(ymd);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
