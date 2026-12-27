export type MessageTree = Record<string, unknown>;

export function isTree(value: unknown): value is MessageTree {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function treeOrEmpty(value: unknown): MessageTree {
  return isTree(value) ? value : {};
}

function isOldCopy(value: unknown, before: unknown, now: unknown): boolean {
  return (
    typeof value === "string" &&
    typeof now === "string" &&
    value === before &&
    before !== now
  );
}

function fillTree(
  source: MessageTree,
  target: MessageTree,
  previousSource: MessageTree,
  prefix: string,
  found: { filled: string[]; stale: string[] },
): MessageTree {
  const entries: [string, unknown][] = Object.entries(source).map(
    ([key, sourceValue]) => {
      const path = `${prefix}${key}`;
      if (!Object.hasOwn(target, key)) {
        if (isTree(sourceValue)) {
          return [key, fillTree(sourceValue, {}, {}, `${path}.`, found)];
        }
        found.filled.push(path);
        return [key, sourceValue];
      }
      const targetValue = target[key];
      if (isTree(sourceValue) && isTree(targetValue)) {
        const previous = treeOrEmpty(previousSource[key]);
        return [
          key,
          fillTree(sourceValue, targetValue, previous, `${path}.`, found),
        ];
      }
      if (isOldCopy(targetValue, previousSource[key], sourceValue)) {
        found.stale.push(path);
      }
      return [key, targetValue];
    },
  );
  const targetOnly = Object.entries(target).filter(
    ([key]) => !Object.hasOwn(source, key),
  );
  return Object.fromEntries([...entries, ...targetOnly]);
}

export function fillMessages(
  source: unknown,
  target: unknown,
  previousSource?: unknown,
): { messages: Record<string, unknown>; filled: string[]; stale: string[] } {
  const found = { filled: new Array<string>(), stale: new Array<string>() };
  const messages = fillTree(
    treeOrEmpty(source),
    treeOrEmpty(target),
    treeOrEmpty(previousSource),
    "",
    found,
  );
  return { messages, ...found };
}
