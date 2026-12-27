export const MAX_TRACKED_REQUESTS = 200;

export function setWithinBound<K, V>(
  tracked: Map<K, V>,
  key: K,
  value: V,
): V | undefined {
  tracked.set(key, value);
  if (tracked.size <= MAX_TRACKED_REQUESTS) {
    return undefined;
  }
  const [oldestKey, oldestValue] = tracked.entries().next().value as [K, V];
  tracked.delete(oldestKey);
  return oldestValue;
}
