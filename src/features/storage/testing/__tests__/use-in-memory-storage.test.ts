// @vitest-environment node
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { fsCalls, s3Constructed, s3Send, storageRoot } = await vi.hoisted(
  async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    return {
      fsCalls: [] as string[],
      s3Constructed: vi.fn(),
      s3Send: vi.fn(),
      storageRoot: mkdtempSync(`${tmpdir()}/gato-in-memory-`),
    };
  },
);

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  const spied = Object.fromEntries(
    Object.entries(actual).map(([name, value]) => [
      name,
      typeof value === "function"
        ? (...args: unknown[]) => {
            fsCalls.push(name);
            return (value as (...inner: unknown[]) => unknown)(...args);
          }
        : value,
    ]),
  );
  return { ...spied, default: spied };
});
vi.mock("@aws-sdk/client-s3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aws-sdk/client-s3")>();
  return {
    ...actual,
    S3Client: class {
      send = s3Send;
      constructor(...args: unknown[]) {
        s3Constructed(...args);
      }
    },
  };
});
vi.mock("@/modules.data.generated", () => ({
  modules: [{ key: "storage", nav: [], routePrefixes: [] }],
}));
vi.mock("@/env", () => ({ env: {} }));

const KEY = "orgs/o1/exports/a.csv";
const bytes = (text: string) => new TextEncoder().encode(text);

const STORAGE_VARIABLES = [
  "STORAGE_PROVIDER",
  "STORAGE_LOCAL_PATH",
  "S3_ENDPOINT",
  "S3_REGION",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
];

function useLocalEnv(): void {
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", storageRoot);
}

function useS3Env(): void {
  vi.stubEnv("STORAGE_PROVIDER", "s3");
  vi.stubEnv("S3_ENDPOINT", "http://localhost:9100");
  vi.stubEnv("S3_REGION", "auto");
  vi.stubEnv("S3_BUCKET", "bucket");
  vi.stubEnv("S3_ACCESS_KEY_ID", "key");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "secret");
}

async function load() {
  vi.resetModules();
  const testing = await import("@/features/storage/testing");
  const memory = await import("@/features/storage/testing/in-memory-storage");
  const api = await import("@/features/storage/api");
  return { ...testing, ...memory, api };
}

const handles: { reset(): void }[] = [];

function track<T extends { reset(): void }>(handle: T): T {
  handles.push(handle);
  return handle;
}

beforeEach(async () => {
  for (const name of STORAGE_VARIABLES) {
    vi.stubEnv(name, "");
  }
  vi.stubEnv("NODE_ENV", "test");
  s3Constructed.mockReset();
  s3Send.mockReset();
  const { rm } = await import("node:fs");
  await new Promise<void>((resolve) => {
    rm(storageRoot, { recursive: true, force: true }, () => resolve());
  });
  fsCalls.length = 0;
});

afterEach(() => {
  while (handles.length > 0) {
    handles.pop()?.reset();
  }
  vi.unstubAllEnvs();
});

afterAll(async () => {
  const { rmSync } = await import("node:fs");
  rmSync(storageRoot, { recursive: true, force: true });
});

describe("useInMemoryStorage", () => {
  it("makes putObject readable through getObject without touching the filesystem", async () => {
    useLocalEnv();
    const { useInMemoryStorage, api } = await load();
    track(useInMemoryStorage());
    const scope = api.organizationScope({ organizationId: "o1" });

    await api.putObject(scope, KEY, bytes("id\n1\n"), "text/csv");

    expect(await api.getObject(scope, KEY)).toEqual({
      body: bytes("id\n1\n"),
      contentType: "text/csv",
    });
    expect(fsCalls).toEqual([]);
  });

  it("makes putObject readable through getObject without creating or calling an S3 client", async () => {
    useS3Env();
    const { useInMemoryStorage, api } = await load();
    track(useInMemoryStorage());
    const scope = api.organizationScope({ organizationId: "o1" });

    await api.putObject(scope, KEY, bytes("id\n1\n"), "text/csv");

    expect(await api.getObject(scope, KEY)).toEqual({
      body: bytes("id\n1\n"),
      contentType: "text/csv",
    });
    expect(s3Constructed).toHaveBeenCalledTimes(0);
    expect(s3Send).toHaveBeenCalledTimes(0);
    expect(fsCalls).toEqual([]);
  });

  it("stores the object in the returned in-memory storage", async () => {
    useLocalEnv();
    const { useInMemoryStorage, api } = await load();
    const memory = track(useInMemoryStorage());

    await api.putObject(
      api.organizationScope({ organizationId: "o1" }),
      KEY,
      bytes("a"),
      "text/csv",
    );

    expect(memory.storage.keys()).toEqual([KEY]);
  });

  it("installs the storage passed to it", async () => {
    useLocalEnv();
    const { useInMemoryStorage, createInMemoryStorage, api } = await load();
    const given = createInMemoryStorage();
    given.seed(KEY, new Date("2026-01-01T00:00:00.000Z"));

    const memory = track(useInMemoryStorage(given));

    expect(memory.storage).toBe(given);
    expect(
      await api.getObject(api.organizationScope({ organizationId: "o1" }), KEY),
    ).not.toBeNull();
    expect(fsCalls).toEqual([]);
  });

  it("takes over from a provider that was already in use", async () => {
    useLocalEnv();
    const { useInMemoryStorage, api } = await load();
    const scope = api.organizationScope({ organizationId: "o1" });
    expect(await api.getObject(scope, KEY)).toBeNull();
    fsCalls.length = 0;

    const memory = track(useInMemoryStorage());
    await api.putObject(scope, KEY, bytes("a"), "text/csv");

    expect(memory.storage.keys()).toEqual([KEY]);
    expect(fsCalls).toEqual([]);
  });

  it("still rejects a key of another organization with StorageScopeError", async () => {
    useLocalEnv();
    const { useInMemoryStorage, api } = await load();
    const memory = track(useInMemoryStorage());

    await expect(
      api.putObject(
        api.organizationScope({ organizationId: "o1" }),
        "orgs/o2/exports/a.csv",
        bytes("a"),
        "text/csv",
      ),
    ).rejects.toBeInstanceOf(api.StorageScopeError);
    expect(memory.storage.keys()).toEqual([]);
  });

  it("throws outside NODE_ENV test", async () => {
    useLocalEnv();
    const { useInMemoryStorage } = await load();
    vi.stubEnv("NODE_ENV", "production");

    expect(() => useInMemoryStorage()).toThrow(
      "overrideStorage is only available when NODE_ENV is test",
    );
  });
});

describe("useInMemoryStorage reset", () => {
  it("restores the configured provider when no other override was active", async () => {
    useLocalEnv();
    const { useInMemoryStorage, api } = await load();
    const scope = api.organizationScope({ organizationId: "o1" });
    const memory = useInMemoryStorage();
    await api.putObject(scope, KEY, bytes("a"), "text/csv");

    memory.reset();

    expect(await api.getObject(scope, KEY)).toBeNull();
    expect(fsCalls.length).toBeGreaterThan(0);
  });

  it("restores the previous in-memory storage when two are stacked", async () => {
    useLocalEnv();
    const { useInMemoryStorage, api } = await load();
    const scope = api.organizationScope({ organizationId: "o1" });
    const outer = track(useInMemoryStorage());
    const inner = useInMemoryStorage();
    await api.putObject(
      scope,
      "orgs/o1/exports/inner.csv",
      bytes("i"),
      "text/csv",
    );

    inner.reset();
    await api.putObject(
      scope,
      "orgs/o1/exports/outer.csv",
      bytes("o"),
      "text/csv",
    );

    expect(outer.storage.keys()).toEqual(["orgs/o1/exports/outer.csv"]);
    expect(inner.storage.keys()).toEqual(["orgs/o1/exports/inner.csv"]);
    expect(fsCalls).toEqual([]);
  });
});
