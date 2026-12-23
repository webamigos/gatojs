// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const { mockFindKey, mockUpdateKey, mockReadOrganization, records } =
  vi.hoisted(() => ({
    mockFindKey: vi.fn(),
    mockUpdateKey: vi.fn(),
    mockReadOrganization: vi.fn(),
    records: [] as unknown[],
  }));

vi.mock("@/env", () => ({
  env: { API_KEY_PEPPER: "p".repeat(32), API_RATE_LIMIT_PER_MINUTE: 300 },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    apiKey: { findUnique: mockFindKey, update: mockUpdateKey },
    organization: { findUniqueOrThrow: mockReadOrganization },
  },
}));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: async () => null,
}));
vi.mock("@/shared/lib/auth", () => ({ auth: { options: {} } }));
vi.mock("@/shared/lib/call-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/call-log")>()),
  recordCall: (record: unknown) => {
    records.push(record);
  },
}));

const API_KEYS_MODULE: ModuleDef = {
  key: "api-keys",
  nav: [],
  routePrefixes: ["/api-keys"],
  roles: ["owner", "admin"],
  apiScopes: [
    { key: "organization:read", labelKey: "read" },
    { key: "other:read", labelKey: "other" },
  ],
};

async function loadRoute(apiKeysEnabled: boolean) {
  vi.resetModules();
  vi.doMock("@/modules.generated", () => ({ modules: [API_KEYS_MODULE] }));
  vi.doMock("@/modules.client.generated", async () => {
    const { applyGatoConfig } =
      await import("@/shared/lib/modules/gato-config");
    const modules: ModuleDef[] = [
      { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
      API_KEYS_MODULE,
    ];
    return {
      authClientPlugins: [],
      clientModules: applyGatoConfig(
        modules,
        apiKeysEnabled ? {} : { modules: { "api-keys": { enabled: false } } },
      ),
    };
  });
  vi.doMock("@/modules.data.generated", async () => ({
    modules: (await import("@/modules.client.generated")).clientModules,
  }));
  return import("../route");
}

function requestWith(authorization: string | null) {
  const headers = new Headers();
  if (authorization !== null) {
    headers.set("authorization", authorization);
  }
  return new Request("http://localhost/api/v1/organization", { headers });
}

function storedKey(scopes: string[]) {
  return {
    id: "key-1",
    organizationId: "org-1",
    scopes,
    revokedAt: null,
    expiresAt: null,
  };
}

beforeEach(() => {
  records.length = 0;
  mockFindKey.mockReset().mockResolvedValue(storedKey(["organization:read"]));
  mockUpdateKey.mockReset().mockResolvedValue({});
  mockReadOrganization
    .mockReset()
    .mockResolvedValue({ id: "org-1", name: "Org 1", slug: "org-1" });
});

describe("GET /api/v1/organization with api-keys disabled", () => {
  it("answers 404 with an empty body and no-store for a valid-looking key", async () => {
    const { GET } = await loadRoute(false);

    const response = await GET(requestWith("Bearer gato_live_abc"));

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 404 without an Authorization header, not 401", async () => {
    const { GET } = await loadRoute(false);

    const response = await GET(requestWith(null));

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  it("does not look up the key, read the organization or record the call", async () => {
    const { GET } = await loadRoute(false);

    await GET(requestWith("Bearer gato_live_abc"));

    expect(mockFindKey).not.toHaveBeenCalled();
    expect(mockReadOrganization).not.toHaveBeenCalled();
    expect(records).toEqual([]);
  });
});

describe("GET /api/v1/organization with api-keys enabled", () => {
  it("answers 200 with the organization of the key and the quota headers", async () => {
    const { GET } = await loadRoute(true);

    const response = await GET(requestWith("Bearer gato_live_abc"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id: "org-1",
      name: "Org 1",
      slug: "org-1",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("ratelimit-policy")).toBe(
      '"default";q=300;w=60',
    );
    expect(mockReadOrganization).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "org-1" } }),
    );
  });

  it("records the call as organization.read", async () => {
    const { GET } = await loadRoute(true);

    await GET(requestWith("Bearer gato_live_abc"));

    expect(records).toMatchObject([
      {
        organizationId: "org-1",
        credentialId: "key-1",
        operation: "organization.read",
        method: "GET",
        status: 200,
        outcome: "ok",
      },
    ]);
  });

  it("answers 403 to a key without the organization:read scope", async () => {
    mockFindKey.mockResolvedValue(storedKey(["other:read"]));
    const { GET } = await loadRoute(true);

    const response = await GET(requestWith("Bearer gato_live_abc"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "scope" });
    expect(mockReadOrganization).not.toHaveBeenCalled();
  });

  it("answers 401 to an unknown key", async () => {
    mockFindKey.mockResolvedValue(null);
    const { GET } = await loadRoute(true);

    const response = await GET(requestWith("Bearer wrong"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "invalid" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mockReadOrganization).not.toHaveBeenCalled();
  });
});

describe("/api/v1/organization route config", () => {
  it("runs on the Node.js runtime and is always dynamic", async () => {
    const route = await loadRoute(true);

    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
  });
});
