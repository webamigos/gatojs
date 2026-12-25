const MAX_ENTRIES = 10_000;

// WHY: a key is deleted before it is set again, so the first key of the map is always the
// oldest one.
export function setNewestEntry<K, T>(
  entries: Map<K, T>,
  key: K,
  value: T,
): void {
  entries.delete(key);
  entries.set(key, value);
  if (entries.size > MAX_ENTRIES) {
    entries.delete(entries.keys().next().value as K);
  }
}
