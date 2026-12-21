export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function finite(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function unit(value: unknown) {
  const number = finite(value);
  return number !== undefined && number >= 0 && number <= 1
    ? number
    : undefined;
}

export function unavailable(value: unknown) {
  return isRecord(value) && value["available"] === false;
}

export function listOf<T>(
  value: unknown,
  parse: (item: unknown) => T | undefined,
  max: number,
) {
  if (!Array.isArray(value) || value.length > max) return undefined;
  const items: unknown[] = value;
  const parsed = items
    .map(parse)
    .filter((item): item is T => item !== undefined);
  return parsed.length === items.length ? parsed : undefined;
}

export function numbersOf(
  value: unknown,
  count: number,
  read: (item: unknown) => number | undefined,
) {
  const items = listOf(value, read, count);
  return items?.length === count ? items : undefined;
}
