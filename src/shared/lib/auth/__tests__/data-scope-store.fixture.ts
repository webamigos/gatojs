type Entries = Record<string, unknown>;

interface StoredRequest {
  id: string;
  organizationId: string;
  inviterId: string;
  status: string;
}

interface RequestQuery {
  where: Entries;
  select?: Record<string, boolean>;
}

export const store = {
  rows: [] as StoredRequest[],
  queries: [] as RequestQuery[],
  failure: null as Error | null,
};

export function resetStore(rows: StoredRequest[]): void {
  store.rows = rows;
  store.queries = [];
  store.failure = null;
}

function listOf(value: unknown): Entries[] {
  return (Array.isArray(value) ? value : [value]) as Entries[];
}

// WHY: like Prisma, an undefined condition is dropped, so a missing id matches every row.
function matches(row: StoredRequest, where: Entries): boolean {
  return Object.entries(where).every(([field, condition]) => {
    if (condition === undefined) {
      return true;
    }
    if (field === "AND") {
      return listOf(condition).every((part) => matches(row, part));
    }
    if (field === "OR") {
      return listOf(condition).some((part) => matches(row, part));
    }
    if (!(field in row)) {
      throw new Error(`the fake database does not know ${field}`);
    }
    return row[field as keyof StoredRequest] === condition;
  });
}

export const fakeDatabase = {
  invitation: {
    async findFirst(query: RequestQuery): Promise<Entries | null> {
      store.queries.push(query);
      if (store.failure !== null) {
        throw store.failure;
      }
      const row = store.rows.find((stored) => matches(stored, query.where));
      return row === undefined
        ? null
        : Object.fromEntries(
            Object.entries(row).filter(
              ([field]) => query.select?.[field] ?? query.select === undefined,
            ),
          );
    },
  },
};
