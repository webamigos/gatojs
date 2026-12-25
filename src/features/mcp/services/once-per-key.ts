export function oncePerKey<K extends WeakKey, V>(
  compute: (key: K) => V,
): (key: K) => V {
  const computed = new WeakMap<K, { value: V }>();
  return (key) => {
    const known = computed.get(key) ?? { value: compute(key) };
    computed.set(key, known);
    return known.value;
  };
}
