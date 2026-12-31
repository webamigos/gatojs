import { APP_STATES, type AppState } from "../effective-value";

const FRESH_FOR_MS = 10_000;
const KNOWN_FOR_MS = 5 * 60_000;
const MAX_ORGANIZATIONS = 1000;

export interface FlagValuesSource {
  readApp(): Promise<{ key: string; state: string }[]>;
  readOrganization(
    organizationId: string,
  ): Promise<{ key: string; enabled: boolean }[]>;
}

export interface FlagValues {
  app(): Promise<ReadonlyMap<string, AppState>>;
  organization(organizationId: string): Promise<ReadonlyMap<string, boolean>>;
  forget(): void;
}

interface FlagValuesOptions {
  now(): number;
  reportFailure(error: unknown): void;
}

type Remembered<Value> = () => Promise<ReadonlyMap<string, Value>>;

const unknownValues: ReadonlyMap<string, never> = new Map<string, never>();

export function areKnown(values: ReadonlyMap<string, unknown>): boolean {
  return values !== unknownValues;
}

function isAppState(state: string): state is AppState {
  return APP_STATES.some((known) => known === state);
}

function remember<Value>(
  read: () => Promise<ReadonlyMap<string, Value>>,
  { now, reportFailure }: FlagValuesOptions,
): Remembered<Value> {
  let lastRead: { at: number; values: ReadonlyMap<string, Value> } | undefined;
  let askedAt = Number.NEGATIVE_INFINITY;
  let pending: Promise<void> | undefined;

  async function refresh(): Promise<void> {
    const at = now();
    try {
      lastRead = { at, values: await read() };
    } catch (error) {
      reportFailure(error);
    }
    askedAt = at;
    pending = undefined;
  }

  return async () => {
    if (pending !== undefined || now() - askedAt >= FRESH_FOR_MS) {
      pending ??= refresh();
      await pending;
    }
    return lastRead !== undefined && now() - lastRead.at < KNOWN_FOR_MS
      ? lastRead.values
      : unknownValues;
  };
}

export function createFlagValues(
  { readApp, readOrganization }: FlagValuesSource,
  options: FlagValuesOptions,
): FlagValues {
  const rememberApp = () =>
    remember(async () => {
      const values = new Map<string, AppState>();
      for (const { key, state } of await readApp()) {
        if (isAppState(state)) {
          values.set(key, state);
        }
      }
      return values;
    }, options);

  const rememberOrganization = (organizationId: string) =>
    remember(async () => {
      const rows = await readOrganization(organizationId);
      return new Map(rows.map(({ key, enabled }) => [key, enabled]));
    }, options);

  let app = rememberApp();
  const organizations = new Map<string, Remembered<boolean>>();

  function askedOrganization(organizationId: string): Remembered<boolean> {
    const values =
      organizations.get(organizationId) ?? rememberOrganization(organizationId);
    // WHY: a Map keeps the order of insertion, so the first key is the one not asked the longest.
    organizations.delete(organizationId);
    organizations.set(organizationId, values);
    if (organizations.size > MAX_ORGANIZATIONS) {
      const [leastRecent] = organizations.keys();
      organizations.delete(leastRecent);
    }
    return values;
  }

  return {
    app: () => app(),
    organization: (organizationId) => askedOrganization(organizationId)(),
    forget() {
      app = rememberApp();
      organizations.clear();
    },
  };
}
