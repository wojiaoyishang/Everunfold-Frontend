/** Local-calendar selection crosses the API boundary as an explicit UTC instant. */
export function calendarDays(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  return Array.from(
    { length: 42 },
    (_, index) => new Date(year, month, 1 - offset + index),
  );
}
export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();
export function localInstant(day: Date, hour: number, minute: number): string {
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    hour,
    minute,
  ).toISOString();
}
export function dateValue(value?: string | null): Date | null {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value) : null;
}
interface AdminDateOptions {
  dateOnly?: boolean;
  timeOnly?: boolean;
  seconds?: boolean;
  zone?: boolean;
}

/** Private-console dates use the browser's local clock. Numeric inputs are epoch milliseconds. */
export function adminDateTime(
  value: string | number | null | undefined,
  options: AdminDateOptions = {},
): string {
  if (value == null || value === "") return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (options.dateOnly) return day;
  let time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (options.seconds) time += `:${pad(date.getSeconds())}`;
  if (options.zone) {
    const offset = -date.getTimezoneOffset();
    const minutes = Math.abs(offset);
    time +=
      offset === 0
        ? " UTC"
        : ` UTC${offset < 0 ? "-" : "+"}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  }
  return options.timeOnly ? time : `${day} ${time}`;
}

export const dateLabel = (value: string) =>
  dateValue(value) ? adminDateTime(value) : value;
