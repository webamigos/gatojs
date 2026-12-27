// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/modules/require-module-enabled", () => ({
  isModuleEnabled: () => true,
}));
vi.mock("@/env", () => ({ env: {} }));

let root: string;

async function loadApi() {
  vi.resetModules();
  return import("../api");
}

const bytes = (text: string) => new TextEncoder().encode(text);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "storage-api-"));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", root);
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

describe("api scoped calls over the configured provider", () => {
  it("round-trips an object written and read with the same organization scope", async () => {
    const api = await loadApi();
    const scope = api.organizationScope({ organizationId: "org1" });
    const key = api.storageKey(scope, "exports", "a.csv");

    await api.putObject(scope, key, bytes("one"), "text/csv");
    const stored = await api.getObject(scope, key);

    expect(key).toBe("orgs/org1/exports/a.csv");
    expect(Array.from(stored!.body)).toEqual([111, 110, 101]);
  });

  it("does not let another organization read, overwrite or delete the object", async () => {
    const api = await loadApi();
    const org1 = api.organizationScope({ organizationId: "org1" });
    const org2 = api.organizationScope({ organizationId: "org2" });
    await api.putObject(
      org1,
      "orgs/org1/exports/a.csv",
      bytes("one"),
      "text/csv",
    );

    await expect(
      api.getObject(org2, "orgs/org1/exports/a.csv"),
    ).rejects.toThrow("Object key is outside the storage scope");
    await expect(
      api.putObject(org2, "orgs/org1/exports/a.csv", bytes("two"), "text/csv"),
    ).rejects.toThrow("Object key is outside the storage scope");
    await expect(
      api.deleteObject(org2, "orgs/org1/exports/a.csv"),
    ).rejects.toThrow("Object key is outside the storage scope");

    const stored = await api.getObject(org1, "orgs/org1/exports/a.csv");
    expect(Array.from(stored!.body)).toEqual([111, 110, 101]);
  });

  it("lists a namespace through the scope", async () => {
    const api = await loadApi();
    const org1 = api.organizationScope({ organizationId: "org1" });
    await api.putObject(
      org1,
      "orgs/org1/exports/a.csv",
      bytes("x"),
      "text/csv",
    );

    const page = await api.listObjects(org1, "exports");

    expect(page.items.map((item) => item.key)).toEqual([
      "orgs/org1/exports/a.csv",
    ]);
  });

  it("lists and deletes the files of one organization under a path", async () => {
    const api = await loadApi();
    const org1 = api.organizationScope({ organizationId: "org1" });
    const org2 = api.organizationScope({ organizationId: "org2" });
    const write = (scope: typeof org1, key: string) =>
      api.putObject(scope, key, bytes("abc"), "text/csv");
    await write(org1, "orgs/org1/exports/rec1/a.csv");
    await write(org1, "orgs/org1/exports/rec1/b.csv");
    await write(org1, "orgs/org1/exports/rec10/c.csv");
    await write(org2, "orgs/org2/exports/rec1/d.csv");

    const page = await api.listObjects(org1, "exports", { under: "rec1" });
    const rest = await api.listObjects(org1, "exports", {
      under: "rec1",
      cursor: "orgs/org1/exports/rec1/a.csv",
    });

    expect(page.items.map(({ key, size }) => ({ key, size }))).toEqual([
      { key: "orgs/org1/exports/rec1/a.csv", size: 3 },
      { key: "orgs/org1/exports/rec1/b.csv", size: 3 },
    ]);
    expect(rest.items.map((item) => item.key)).toEqual([
      "orgs/org1/exports/rec1/b.csv",
    ]);
    await expect(
      api.deleteObjectsUnder(org1, "exports", ""),
    ).rejects.toBeInstanceOf(api.InvalidStorageKeyError);
    expect(await api.deleteObjectsUnder(org1, "exports", "rec1")).toBe(2);
    expect(await api.deleteObjectsUnder(org1, "exports", "rec1")).toBe(0);
    expect(
      (await api.listObjects(org1, "exports")).items.map((item) => item.key),
    ).toEqual(["orgs/org1/exports/rec10/c.csv"]);
    expect(
      (await api.listObjects(org2, "exports")).items.map((item) => item.key),
    ).toEqual(["orgs/org2/exports/rec1/d.csv"]);
  });

  it("exposes the key helpers and error classes", async () => {
    const api = await loadApi();

    expect(api.storageKey(api.globalScope(), "avatars", "u1.png")).toBe(
      "global/avatars/u1.png",
    );
    expect(api.parseStorageKey("global/avatars/u1.png")).toEqual({
      scope: { kind: "global" },
      namespace: "avatars",
      path: "u1.png",
    });
    expect(new api.StorageScopeError().name).toBe("StorageScopeError");
    expect(new api.InvalidStorageKeyError().name).toBe(
      "InvalidStorageKeyError",
    );
  });
});

describe("api withoutStorageScope", () => {
  it("rejects an empty reason", async () => {
    const api = await loadApi();

    await expect(
      api.withoutStorageScope("  ", async () => "never"),
    ).rejects.toThrow("withoutStorageScope needs a reason");
  });

  it("hands out the configured provider that sees every organization", async () => {
    const api = await loadApi();
    await api.putObject(
      api.organizationScope({ organizationId: "org2" }),
      "orgs/org2/exports/a.csv",
      bytes("x"),
      "text/csv",
    );
    await api.putObject(
      api.organizationScope({ organizationId: "org1" }),
      "orgs/org1/exports/a.csv",
      bytes("x"),
      "text/csv",
    );

    const page = await api.withoutStorageScope("test sweep", (provider) =>
      provider.listPrefixes("orgs/"),
    );

    expect(page.prefixes).toEqual(["orgs/org1/", "orgs/org2/"]);
  });
});

describe("assertKeyInScope", () => {
  it("accepts a key of the organization and refuses one of another organization or a malformed one", async () => {
    const api = await loadApi();
    const org1 = api.organizationScope({ organizationId: "org1" });

    expect(() =>
      api.assertKeyInScope(org1, "orgs/org1/exports/a.csv"),
    ).not.toThrow();
    expect(() => api.assertKeyInScope(org1, "orgs/org2/exports/a.csv")).toThrow(
      api.StorageScopeError,
    );
    expect(() => api.assertKeyInScope(org1, "orgs/org1/a.csv")).toThrow(
      api.InvalidStorageKeyError,
    );
  });
});
