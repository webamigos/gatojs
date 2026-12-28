export function messageAt(messages: unknown, labelKey: string): unknown {
  return labelKey
    .split(".")
    .reduce<unknown>(
      (group, name) =>
        typeof group === "object" &&
        group !== null &&
        Object.hasOwn(group, name)
          ? Reflect.get(group, name)
          : undefined,
      messages,
    );
}
