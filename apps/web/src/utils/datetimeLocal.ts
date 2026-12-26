export function toDatetimeLocal(value: string | Date): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');

  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(
    date.getMonth() + 1
  )}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDatetimeLocal(
  value: string,
  ...exactTimes: (string | null | undefined)[]
): string {
  const minute = toDatetimeLocal(value);

  return (
    exactTimes.find((time) => time && toDatetimeLocal(time) === minute) ??
    new Date(value).toISOString()
  );
}

export type DatetimeLocalRange = { min: string | undefined; max: string };

export function isWithinRange(
  value: string,
  { min, max }: DatetimeLocalRange
): boolean {
  return Boolean(value) && (!min || value >= min) && value <= max;
}
