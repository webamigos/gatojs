import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { read, touched } = vi.hoisted(() => {
  const read: string[] = [];
  return {
    read,
    touched: (name: string) =>
      new Proxy(
        {},
        {
          get(_target, property) {
            read.push(`${name}.${String(property)}`);
            return undefined;
          },
        },
      ),
  };
});

vi.mock("@/env", () => ({ env: touched("env") }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: touched("prisma") }));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: () => {
    read.push("redis");
    return Promise.resolve(null);
  },
}));
vi.mock("@/shared/lib/auth", () => ({ auth: { options: {} } }));

const load = async () => (await import("../api-key-route")).apiKeyRoute;

let apiKeyRoute: Awaited<ReturnType<typeof load>>;

const handler = () => new Response("ok");

function createWithPolicies(...names: string[]) {
  return () =>
    apiKeyRoute(
      {
        module: "api-keys",
        scope: "organization:read",
        operation: "organization.read",
        limits: names.map((name) => ({ name, max: 5 })),
      },
      handler,
    );
}

function createWithLimits(...limits: { name: string; max: number }[]) {
  return () =>
    apiKeyRoute(
      {
        module: "api-keys",
        scope: "organization:read",
        operation: "organization.read",
        limits,
      },
      handler,
    );
}

function createWithOperation(operation: string) {
  return () =>
    apiKeyRoute(
      { module: "api-keys", scope: "organization:read", operation },
      handler,
    );
}

beforeEach(async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("REDIS_URL", undefined);
  vi.stubEnv("API_KEY_PEPPER", undefined);
  vi.resetModules();
  apiKeyRoute = await load();
  read.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("creating a route", () => {
  it("reads no variable, no database and no Redis, so next build can import it", () => {
    expect(createWithPolicies("export")).not.toThrow();
    expect(read).toEqual([]);
  });

  it.each(["export", "export-2", "bulk-import"])(
    "accepts the policy name %s",
    (name) => {
      expect(createWithPolicies(name)).not.toThrow();
    },
  );

  it.each([
    [
      "Export",
      'apiKeyRoute: policy "Export" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
    [
      "default",
      'apiKeyRoute: policy "default" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
    [
      "",
      'apiKeyRoute: policy "" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
    [
      "bulk export",
      'apiKeyRoute: policy "bulk export" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
    [
      "bulk_export",
      'apiKeyRoute: policy "bulk_export" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
    [
      "exportX",
      'apiKeyRoute: policy "exportX" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
    [
      'export";q=9',
      'apiKeyRoute: policy "export";q=9" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
    [
      "export\n",
      'apiKeyRoute: policy "export\n" must use lowercase letters, digits and "-", and "default" is reserved',
    ],
  ])("refuses the policy name %j", (name, message) => {
    expect(createWithPolicies(name)).toThrow(new Error(message));
  });

  it("checks every policy, not only the first", () => {
    expect(createWithPolicies("export", "default")).toThrow(
      new Error(
        'apiKeyRoute: policy "default" must use lowercase letters, digits and "-", and "default" is reserved',
      ),
    );
  });

  it.each([
    ["next to each other", ["export", "export"]],
    ["with another between them", ["export", "bulk-import", "export"]],
  ])("refuses two policies with one name %s", (_name, names) => {
    expect(createWithPolicies(...names)).toThrow(
      new Error('apiKeyRoute: policy "export" is listed twice'),
    );
  });

  it("accepts two policies with two names", () => {
    expect(createWithPolicies("export", "export-2")).not.toThrow();
  });

  it.each([
    [0, 'apiKeyRoute: policy "export" needs a whole number above 0 as max'],
    [-1, 'apiKeyRoute: policy "export" needs a whole number above 0 as max'],
    [1.5, 'apiKeyRoute: policy "export" needs a whole number above 0 as max'],
    [
      Number.NaN,
      'apiKeyRoute: policy "export" needs a whole number above 0 as max',
    ],
    [
      Number.POSITIVE_INFINITY,
      'apiKeyRoute: policy "export" needs a whole number above 0 as max',
    ],
  ])("refuses a policy with max %d", (max, message) => {
    expect(createWithLimits({ name: "export", max })).toThrow(
      new Error(message),
    );
  });

  it("checks the max of every policy, not only the first", () => {
    expect(
      createWithLimits(
        { name: "export", max: 5 },
        { name: "bulk-import", max: 0 },
      ),
    ).toThrow(
      new Error(
        'apiKeyRoute: policy "bulk-import" needs a whole number above 0 as max',
      ),
    );
  });

  it("accepts a policy with max 1", () => {
    expect(createWithLimits({ name: "export", max: 1 })).not.toThrow();
  });

  it.each(["organization.read", "deliveries.list", "billing.invoices.list"])(
    "accepts the operation %s",
    (operation) => {
      expect(createWithOperation(operation)).not.toThrow();
    },
  );

  it.each([
    [
      "Deliveries",
      'apiKeyRoute: operation "Deliveries" must look like "deliveries.list"',
    ],
    [
      "deliveries",
      'apiKeyRoute: operation "deliveries" must look like "deliveries.list"',
    ],
    [
      "deliveries.",
      'apiKeyRoute: operation "deliveries." must look like "deliveries.list"',
    ],
    [
      ".list",
      'apiKeyRoute: operation ".list" must look like "deliveries.list"',
    ],
    [
      "Deliveries.list",
      'apiKeyRoute: operation "Deliveries.list" must look like "deliveries.list"',
    ],
    [
      "deliveries.list?q=1",
      'apiKeyRoute: operation "deliveries.list?q=1" must look like "deliveries.list"',
    ],
    [
      "/api/v1/deliveries.list",
      'apiKeyRoute: operation "/api/v1/deliveries.list" must look like "deliveries.list"',
    ],
    ["", 'apiKeyRoute: operation "" must look like "deliveries.list"'],
  ])("refuses the operation %j", (operation, message) => {
    expect(createWithOperation(operation)).toThrow(new Error(message));
  });
});
