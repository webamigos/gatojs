function storableText(text: string): string {
  return text.toWellFormed().replaceAll("\u0000", "\ufffd");
}

function hasToJSON(
  value: object,
): value is { toJSON: (key: string) => unknown } {
  return typeof (value as { toJSON?: unknown }).toJSON === "function";
}

function storableItems(items: readonly unknown[]): readonly unknown[] {
  const stored = items.map((item, index) => storableData(item, String(index)));
  return stored.every((item, index) => Object.is(item, items[index]))
    ? items
    : stored;
}

function storableEntries(value: object): object {
  // WHY: JSON has no functions, and a copied toJSON could bring the original text back.
  const entries = Object.entries(value).filter(
    ([, entry]) => typeof entry !== "function",
  );
  const stored = entries.map(
    ([key, entry]) => [storableText(key), storableData(entry, key)] as const,
  );
  return stored.every(
    ([key, entry], index) =>
      key === entries[index]![0] && Object.is(entry, entries[index]![1]),
  )
    ? value
    : Object.fromEntries(stored);
}

function storableContent(value: unknown): unknown {
  if (typeof value === "string") {
    return storableText(value);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  return Array.isArray(value) ? storableItems(value) : storableEntries(value);
}

export function storableData(value: unknown, key = ""): unknown {
  if (typeof value !== "object" || value === null || !hasToJSON(value)) {
    return storableContent(value);
  }
  // WHY: like JSON.stringify, toJSON is called once and not again on its own result.
  const json = value.toJSON(key);
  const stored = storableContent(json);
  return Object.is(stored, json) ? value : stored;
}
