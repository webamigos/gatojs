function sortedKeys(value: unknown): string[] {
  return Object.keys(value ?? {}).sort();
}

export function prismaFingerprint(
  namespace: Readonly<Record<string, unknown>>,
): string {
  return JSON.stringify(
    sortedKeys(namespace.ModelName).map((model) => [
      model,
      sortedKeys(namespace[`${model}ScalarFieldEnum`]),
    ]),
  );
}
