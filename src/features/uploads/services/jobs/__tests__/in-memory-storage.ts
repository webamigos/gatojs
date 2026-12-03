export interface FakeObject {
  key: string;
  lastModified: Date;
}

const PAGE_SIZE = 2;

export function createInMemoryStorage() {
  let objects: FakeObject[] = [];
  const listCalls: { prefix: string; cursor: string | undefined }[] = [];
  const listPrefixesCalls: { prefix: string; cursor: string | undefined }[] =
    [];
  const deletedKeys: string[] = [];

  function page<T extends { sortKey: string }>(
    entries: T[],
    cursor: string | undefined,
  ): { slice: T[]; cursor?: string } {
    const sorted = entries
      .filter((entry) => cursor === undefined || entry.sortKey > cursor)
      .sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
    const slice = sorted.slice(0, PAGE_SIZE);
    const last = slice[slice.length - 1];
    return sorted.length > PAGE_SIZE && last !== undefined
      ? { slice, cursor: last.sortKey }
      : { slice };
  }

  return {
    seed(key: string, lastModified: Date): void {
      objects.push({ key, lastModified });
    },
    reset(): void {
      objects = [];
      listCalls.length = 0;
      listPrefixesCalls.length = 0;
      deletedKeys.length = 0;
    },
    keys(): string[] {
      return objects.map((object) => object.key).sort();
    },
    listCalls,
    listPrefixesCalls,
    deletedKeys,
    async listObjects(prefix: string, cursor?: string) {
      listCalls.push({ prefix, cursor });
      const matching = objects
        .filter((object) => object.key.startsWith(prefix))
        .map((object) => ({ ...object, sortKey: object.key }));
      const result = page(matching, cursor);
      return {
        items: result.slice.map(({ key, lastModified }) => ({
          key,
          lastModified,
        })),
        ...(result.cursor === undefined ? {} : { cursor: result.cursor }),
      };
    },
    async listObjectPrefixes(prefix: string, cursor?: string) {
      listPrefixesCalls.push({ prefix, cursor });
      const children = new Set<string>();
      for (const object of objects) {
        if (!object.key.startsWith(prefix)) {
          continue;
        }
        const rest = object.key.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash > 0) {
          children.add(`${prefix}${rest.slice(0, slash + 1)}`);
        }
      }
      const result = page(
        [...children].map((child) => ({ sortKey: child })),
        cursor,
      );
      return {
        prefixes: result.slice.map((entry) => entry.sortKey),
        ...(result.cursor === undefined ? {} : { cursor: result.cursor }),
      };
    },
    async deleteObject(key: string): Promise<void> {
      deletedKeys.push(key);
      objects = objects.filter((object) => object.key !== key);
    },
  };
}
