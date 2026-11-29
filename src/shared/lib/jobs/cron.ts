type FieldRange = readonly [min: number, max: number];

const FIELD_RANGES: readonly FieldRange[] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

const DAY_OF_MONTH = 2;
const MONTH = 3;
const DAY_OF_WEEK = 4;
const SUNDAY_ALIAS = 7;
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const ITEM_PATTERN = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/;

export function splitCronFields(expression: string): string[] {
  return expression.trim().split(/\s+/);
}

function itemBounds(
  start: string | undefined,
  end: string | undefined,
  range: FieldRange,
): FieldRange {
  if (start === undefined) {
    return range;
  }
  return [Number(start), Number(end ?? start)];
}

function isValidItem(item: string, range: FieldRange): boolean {
  const match = ITEM_PATTERN.exec(item);
  if (match === null) {
    return false;
  }
  const [, start, end, step] = match;
  const [low, high] = itemBounds(start, end, range);
  const [min, max] = range;
  const stepValue = Number(step ?? 1);
  return (
    low >= min &&
    high <= max &&
    low <= high &&
    stepValue >= 1 &&
    stepValue <= max
  );
}

function itemValues(item: string, range: FieldRange): number[] {
  const match = ITEM_PATTERN.exec(item);
  const [, start, end, step] = match ?? [];
  const [low, bounded] = itemBounds(start, end, range);
  const high =
    step !== undefined && start !== undefined && end === undefined
      ? range[1]
      : bounded;
  const stepValue = Number(step ?? 1);
  const values: number[] = [];
  for (let value = low; value <= high; value += stepValue) {
    values.push(value);
  }
  return values;
}

function fieldValues(field: string, range: FieldRange, index: number) {
  const items = field.split(",").map((item) => {
    const values = itemValues(item, range);
    return new Set(
      index === DAY_OF_WEEK
        ? values.map((value) => (value === SUNDAY_ALIAS ? 0 : value))
        : values,
    );
  });
  return items.map((set) => [...set]);
}

function hasOverlappingItems(field: string, range: FieldRange, index: number) {
  const all = fieldValues(field, range, index).flat();
  return new Set(all).size !== all.length;
}

function isValidField(
  field: string,
  range: FieldRange,
  index: number,
): boolean {
  return (
    field.split(",").every((item) => isValidItem(item, range)) &&
    !hasOverlappingItems(field, range, index)
  );
}

function hasReachableDayOfMonth(fields: string[]): boolean {
  if (fields[DAY_OF_WEEK] === "*") {
    const months = itemsOf(fields[MONTH], FIELD_RANGES[MONTH]);
    const longest = Math.max(...months.map((m) => DAYS_IN_MONTH[m - 1]));
    const smallestDay = Math.min(
      ...itemsOf(fields[DAY_OF_MONTH], FIELD_RANGES[DAY_OF_MONTH]),
    );
    return smallestDay <= longest;
  }
  return true;
}

function itemsOf(field: string, range: FieldRange): number[] {
  return field.split(",").flatMap((item) => itemValues(item, range));
}

export function isFiveFieldCron(expression: string): boolean {
  const fields = splitCronFields(expression);
  return (
    fields.length === FIELD_RANGES.length &&
    FIELD_RANGES.every((range, index) =>
      isValidField(fields[index], range, index),
    ) &&
    hasReachableDayOfMonth(fields)
  );
}
