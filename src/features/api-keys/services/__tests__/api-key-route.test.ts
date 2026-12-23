import { inspect } from "node:util";
import { notFound } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFindUnique,
  mockUpdate,
  mockCreateMany,
  mockAfter,
  mockLogger,
  registry,
  records,
} = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockCreateMany: vi.fn(),
  mockAfter: vi.fn(),
  mockLogger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  registry: { modules: [] as unknown[] },
  records: [] as unknown[],
}));

vi.mock("@/env", () => ({
  env: { API_KEY_PEPPER: "p".repeat(32), API_RATE_LIMIT_PER_MINUTE: 300 },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    apiKey: { findUnique: mockFindUnique, update: mockUpdate },
    apiCallLog: { createMany: mockCreateMany },
  },
}));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: async () => null,
}));
vi.mock("@/shared/lib/auth", () => ({ auth: { options: {} } }));
vi.mock("@/modules.generated", () => ({
  get modules() {
    return registry.modules;
  },
}));
vi.mock("@/modules.data.generated", () => ({
  get modules() {
    return registry.modules;
  },
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: mockAfter,
}));
vi.mock("@/shared/lib/call-log", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/shared/lib/call-log")>();
  return {
    ...original,
    recordCall: (record: Parameters<typeof original.recordCall>[0]) => {
      records.push(record);
      original.recordCall(record);
    },
  };
});

import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import {
  clearSharedState,
  loadInNewProcess,
  loadModuleCopy,
} from "./process-copy-fixture";

const KEY = "gato_project_live_abc123DEFsecretTail0001";
const KEY_HASH =
  "1464238955262f8d868015fbaefe416603f2ed9ca37c7a3e514c01678ca7ca04";
const ADDRESS = "203.0.113.7";
const CORRELATION_ID = "0190a000-0000-7000-8000-000000000001";
const START = Date.parse("2026-12-22T12:00:00.000Z");
const YESTERDAY = new Date("2026-12-21T12:00:00.000Z");
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const API_KEYS_MODULE = {
  key: "api-keys",
  nav: [],
  routePrefixes: ["/api-keys"],
  apiScopes: [
    { key: "organization:read", labelKey: "read" },
    { key: "deliveries:read", labelKey: "deliveries" },
  ],
};
const DELIVERIES_MODULE = {
  key: "deliveries",
  nav: [],
  routePrefixes: ["/deliveries"],
};

const ORGANIZATION_READ = {
  module: "api-keys",
  scope: "organization:read",
  operation: "organization.read",
};
const DELIVERIES_LIST = {
  module: "deliveries",
  scope: "organization:read",
  operation: "deliveries.list",
};
const WITH_EXPORT = {
  ...ORGANIZATION_READ,
  limits: [{ name: "export", max: 5 }],
};

const ACCEPTED_CALL = {
  organizationId: "org-a",
  credentialType: "api_key",
  credentialId: "key-1",
  userId: null,
  operation: "organization.read",
  method: "GET",
  status: 200,
  outcome: "ok",
  reason: null,
  durationMs: 12,
  correlationId: "0190a000-0000-7000-8000-000000000001",
  refusal: false,
};

const load = async () => (await import("../api-key-route")).apiKeyRoute;

type ApiKeyRoute = Awaited<ReturnType<typeof load>>;
type Handler = Parameters<ApiKeyRoute>[1];

let apiKeyRoute: ApiKeyRoute;

function requestOf(
  key: string | null,
  headers: Record<string, string> = {},
  method = "GET",
): Request {
  return new Request("http://localhost/api/v1/organization?q=url-secret", {
    method,
    headers: {
      "x-forwarded-for": ADDRESS,
      "x-correlation-id": CORRELATION_ID,
      ...(key === null ? {} : { authorization: `Bearer ${key}` }),
      ...headers,
    },
  });
}

function at(milliseconds: number): void {
  vi.advanceTimersByTime(START + milliseconds - Date.now());
}

function answerWith(create: () => Response): Handler {
  return async () => {
    vi.advanceTimersByTime(12);
    return create();
  };
}

const okHandler = answerWith(() => Response.json({ id: "org-a" }));

function throwing(error: unknown): Handler {
  return async () => {
    vi.advanceTimersByTime(12);
    throw error;
  };
}

function storedKey(overrides: Record<string, unknown> = {}): void {
  mockFindUnique.mockImplementation(
    async ({ where }: { where: { hashedKey: string } }) =>
      where.hashedKey === KEY_HASH
        ? {
            id: "key-1",
            organizationId: "org-a",
            scopes: ["organization:read"],
            revokedAt: null,
            expiresAt: null,
            ...overrides,
          }
        : null,
  );
}

function quotaHeaders(response: Response) {
  return {
    policy: response.headers.get("ratelimit-policy"),
    quota: response.headers.get("ratelimit"),
    retryAfter: response.headers.get("retry-after"),
  };
}

const NO_QUOTA = { policy: null, quota: null, retryAfter: null };
const FIRST_CALL_QUOTA = {
  policy: '"default";q=300;w=60',
  quota: '"default";a=299;w=60',
  retryAfter: null,
};

async function callTimes(times: number, call: () => Promise<Response>) {
  for (let index = 0; index < times; index += 1) {
    await call();
  }
}

function pendingWork(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

function loadWithModules(...modules: unknown[]) {
  registry.modules = modules;
  return loadModuleCopy(load);
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date", "performance"],
    now: START,
  });
  mockFindUnique.mockReset();
  mockUpdate.mockReset().mockResolvedValue({});
  mockCreateMany.mockReset().mockResolvedValue({ count: 1 });
  mockAfter.mockReset();
  Object.values(mockLogger).forEach((level) => level.mockReset());
  registry.modules = [API_KEYS_MODULE, DELIVERIES_MODULE];
  records.length = 0;
  storedKey();
  apiKeyRoute = await loadInNewProcess(load);
});

afterEach(() => {
  vi.useRealTimers();
  clearSharedState();
});

describe("an accepted call", () => {
  it("gets the handler's body, the quota headers and no-store", async () => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      okHandler,
    )(requestOf(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "org-a" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(quotaHeaders(response)).toEqual(FIRST_CALL_QUOTA);
  });

  it("is recorded once, with the time of the handler", async () => {
    await apiKeyRoute(ORGANIZATION_READ, okHandler)(requestOf(KEY));

    expect(records).toEqual([ACCEPTED_CALL]);
  });

  it("does not count the time of the key check as time of the handler", async () => {
    const found = mockFindUnique.getMockImplementation();
    mockFindUnique.mockImplementation(async (args: unknown) => {
      vi.advanceTimersByTime(500);
      return found?.(args);
    });
    await apiKeyRoute(ORGANIZATION_READ, okHandler)(requestOf(KEY));

    expect(records).toEqual([ACCEPTED_CALL]);
  });

  it("is recorded with its own operation and method", async () => {
    await apiKeyRoute(DELIVERIES_LIST, okHandler)(requestOf(KEY, {}, "POST"));

    expect(records).toEqual([
      { ...ACCEPTED_CALL, operation: "deliveries.list", method: "POST" },
    ]);
  });

  it("lists two policies in both headers", async () => {
    const response = await apiKeyRoute(WITH_EXPORT, okHandler)(requestOf(KEY));

    expect(quotaHeaders(response)).toEqual({
      policy: '"default";q=300;w=60, "export";q=5;w=60',
      quota: '"default";a=299;w=60, "export";a=4;w=60',
      retryAfter: null,
    });
  });
});

describe("what the handler gets", () => {
  it("the request, the context of the key, the params and the correlation id", async () => {
    const seen: unknown[] = [];
    const request = requestOf(KEY);
    await apiKeyRoute<{ id: string }>(DELIVERIES_LIST, (input) => {
      seen.push(input);
      return new Response("ok");
    })(request, { params: Promise.resolve({ id: "7" }) });

    expect(seen).toEqual([
      {
        request,
        context: {
          organizationId: "org-a",
          apiKeyId: "key-1",
          scopes: ["organization:read"],
        },
        params: { id: "7" },
        correlationId: "0190a000-0000-7000-8000-000000000001",
      },
    ]);
    expect((seen[0] as { request: Request }).request).toBe(request);
  });

  it("empty params when the route is called with one argument", async () => {
    const seen: unknown[] = [];
    const response = await apiKeyRoute(ORGANIZATION_READ, ({ params }) => {
      seen.push(params);
      return new Response("ok");
    })(requestOf(KEY));

    expect(response.status).toBe(200);
    expect(seen).toEqual([{}]);
  });

  it("a new correlation id, the one in the record, when the caller sends a key as the id", async () => {
    const seen: string[] = [];
    await apiKeyRoute(ORGANIZATION_READ, ({ correlationId }) => {
      seen.push(correlationId);
      return new Response("ok");
    })(requestOf(KEY, { "x-correlation-id": KEY }));

    expect(seen).toEqual([expect.stringMatching(UUID)]);
    expect(records).toEqual([
      { ...ACCEPTED_CALL, durationMs: 0, correlationId: seen[0] },
    ]);
  });

  it("the scope of the organization of the key, also after an await, and none after the call", async () => {
    const seen: (string | undefined)[] = [];
    const response = await apiKeyRoute(ORGANIZATION_READ, async () => {
      seen.push(currentRequestOrganization());
      await pendingWork();
      seen.push(currentRequestOrganization());
      return new Response("ok");
    })(requestOf(KEY));

    expect(response.status).toBe(200);
    expect(seen).toEqual(["org-a", "org-a"]);
    expect(currentRequestOrganization()).toBeUndefined();
  });
});

describe("a call over the limit", () => {
  it("gets 429 with the seconds left, and the handler does not run", async () => {
    const handler = vi.fn(() => new Response("ok"));
    const route = apiKeyRoute(ORGANIZATION_READ, handler);
    await callTimes(300, () => route(requestOf(KEY)));
    at(33_000);
    handler.mockClear();
    records.length = 0;

    const response = await route(requestOf(KEY));

    expect(response.status).toBe(429);
    expect(await response.text()).toBe('{"error":"rate_limited"}');
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(quotaHeaders(response)).toEqual({
      policy: '"default";q=300;w=60',
      quota: '"default";a=0;w=27',
      retryAfter: "27",
    });
    expect(handler).not.toHaveBeenCalled();
    expect(records).toEqual([
      {
        ...ACCEPTED_CALL,
        status: 429,
        outcome: "rate_limited",
        durationMs: null,
        refusal: true,
      },
    ]);
  });

  it("is refused by its own policy while the default one has calls left", async () => {
    const route = apiKeyRoute(WITH_EXPORT, okHandler);
    await callTimes(5, () => route(requestOf(KEY)));
    at(20_000);

    const response = await route(requestOf(KEY));

    expect(response.status).toBe(429);
    expect(quotaHeaders(response)).toEqual({
      policy: '"default";q=300;w=60, "export";q=5;w=60',
      quota: '"default";a=294;w=40, "export";a=0;w=40',
      retryAfter: "40",
    });
  });
});

describe("limits with the same name", () => {
  const INVOICES_EXPORT = {
    module: "invoices",
    scope: "organization:read",
    operation: "invoices.export",
    limits: [{ name: "export", max: 5 }],
  };
  const REPORTS_EXPORT = {
    module: "reports",
    scope: "organization:read",
    operation: "reports.export",
    limits: [{ name: "export", max: 2 }],
  };

  function moduleOf(key: string) {
    return { key, nav: [], routePrefixes: [`/${key}`] };
  }

  async function statusesOf(
    times: number,
    call: () => Promise<Response>,
  ): Promise<number[]> {
    const statuses: number[] = [];
    await callTimes(times, async () => {
      const response = await call();
      statuses.push(response.status);
      return response;
    });
    return statuses;
  }

  beforeEach(async () => {
    apiKeyRoute = await loadWithModules(
      API_KEYS_MODULE,
      moduleOf("invoices"),
      moduleOf("reports"),
      moduleOf("invoices-eu"),
    );
  });

  it("leave five calls to invoices after reports used up its two", async () => {
    const invoices = apiKeyRoute(INVOICES_EXPORT, okHandler);
    const reports = apiKeyRoute(REPORTS_EXPORT, okHandler);

    expect(await statusesOf(3, () => reports(requestOf(KEY)))).toEqual([
      200, 200, 429,
    ]);
    expect(await statusesOf(6, () => invoices(requestOf(KEY)))).toEqual([
      200, 200, 200, 200, 200, 429,
    ]);
  });

  it("leave two calls to reports after invoices used up its five", async () => {
    const invoices = apiKeyRoute(INVOICES_EXPORT, okHandler);
    const reports = apiKeyRoute(REPORTS_EXPORT, okHandler);

    expect(await statusesOf(6, () => invoices(requestOf(KEY)))).toEqual([
      200, 200, 200, 200, 200, 429,
    ]);
    expect(await statusesOf(3, () => reports(requestOf(KEY)))).toEqual([
      200, 200, 429,
    ]);
  });

  it("share one count in two routes of one module", async () => {
    const list = apiKeyRoute(INVOICES_EXPORT, okHandler);
    const archive = apiKeyRoute(
      { ...INVOICES_EXPORT, operation: "invoices.archive" },
      okHandler,
    );

    expect(await statusesOf(3, () => list(requestOf(KEY)))).toEqual([
      200, 200, 200,
    ]);
    expect(await statusesOf(2, () => archive(requestOf(KEY)))).toEqual([
      200, 200,
    ]);
    expect((await list(requestOf(KEY))).status).toBe(429);
    expect((await archive(requestOf(KEY))).status).toBe(429);
  });

  it("stay apart when the module and the name read the same together", async () => {
    const invoices = apiKeyRoute(
      { ...INVOICES_EXPORT, limits: [{ name: "eu-export", max: 1 }] },
      okHandler,
    );
    const invoicesEu = apiKeyRoute(
      {
        ...INVOICES_EXPORT,
        module: "invoices-eu",
        limits: [{ name: "export", max: 1 }],
      },
      okHandler,
    );

    expect((await invoices(requestOf(KEY))).status).toBe(200);
    expect((await invoicesEu(requestOf(KEY))).status).toBe(200);
  });

  it("add up in the default limit of the key over all modules", async () => {
    const invoices = apiKeyRoute(
      { ...INVOICES_EXPORT, limits: undefined },
      () => new Response("ok"),
    );
    const reports = apiKeyRoute(
      { ...REPORTS_EXPORT, limits: undefined },
      () => new Response("ok"),
    );
    await callTimes(200, () => invoices(requestOf(KEY)));
    await callTimes(99, () => reports(requestOf(KEY)));

    const last = await reports(requestOf(KEY));

    expect(last.status).toBe(200);
    expect(last.headers.get("ratelimit")).toBe('"default";a=0;w=60');
    expect((await invoices(requestOf(KEY))).status).toBe(429);
    expect((await reports(requestOf(KEY))).status).toBe(429);
  });

  it("are named without the module in the headers, also of a refusal", async () => {
    const invoices = apiKeyRoute(INVOICES_EXPORT, okHandler);
    const reports = apiKeyRoute(REPORTS_EXPORT, okHandler);
    await callTimes(2, () => reports(requestOf(KEY)));

    expect(quotaHeaders(await reports(requestOf(KEY)))).toEqual({
      policy: '"default";q=300;w=60, "export";q=2;w=60',
      quota: '"default";a=297;w=60, "export";a=0;w=60',
      retryAfter: "60",
    });
    expect(quotaHeaders(await invoices(requestOf(KEY)))).toEqual({
      policy: '"default";q=300;w=60, "export";q=5;w=60',
      quota: '"default";a=296;w=60, "export";a=4;w=60',
      retryAfter: null,
    });
  });
});

describe("a refused key", () => {
  it.each([
    ["revoked", { revokedAt: YESTERDAY }],
    ["expired", { expiresAt: YESTERDAY }],
  ])(
    "that is %s gets 401 without quota headers and one record",
    async (error, overrides) => {
      storedKey(overrides);
      const handler = vi.fn(() => new Response("ok"));

      const response = await apiKeyRoute(
        ORGANIZATION_READ,
        handler,
      )(requestOf(KEY));

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error });
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(quotaHeaders(response)).toEqual(NO_QUOTA);
      expect(handler).not.toHaveBeenCalled();
      expect(records).toEqual([
        {
          ...ACCEPTED_CALL,
          status: 401,
          outcome: "denied",
          reason: error,
          durationMs: null,
          refusal: true,
        },
      ]);
    },
  );

  it("without the scope of the route gets 403 with quota headers and one record", async () => {
    storedKey({ scopes: ["deliveries:read"] });
    const handler = vi.fn(() => new Response("ok"));

    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      handler,
    )(requestOf(KEY));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "scope" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(quotaHeaders(response)).toEqual(FIRST_CALL_QUOTA);
    expect(handler).not.toHaveBeenCalled();
    expect(records).toEqual([
      {
        ...ACCEPTED_CALL,
        status: 403,
        outcome: "denied",
        reason: "scope",
        durationMs: null,
        refusal: true,
      },
    ]);
  });
});

describe("a caller without a known key", () => {
  it.each([
    ["missing", null],
    ["invalid", "gato_project_live_unknown"],
  ])("gets 401 %s, no quota headers and no record", async (error, key) => {
    const handler = vi.fn(() => new Response("ok"));

    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      handler,
    )(requestOf(key));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(quotaHeaders(response)).toEqual(NO_QUOTA);
    expect(handler).not.toHaveBeenCalled();
    expect(records).toEqual([]);
    expect(mockAfter).not.toHaveBeenCalled();
  });

  it("gets 429 with only Retry-After and no record when the address is blocked", async () => {
    const handler = vi.fn(() => new Response("ok"));
    const route = apiKeyRoute(ORGANIZATION_READ, handler);
    await callTimes(60, () => route(requestOf(null)));
    at(15_000);

    const response = await route(requestOf(KEY));

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "rate_limited" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(quotaHeaders(response)).toEqual({ ...NO_QUOTA, retryAfter: "45" });
    expect(handler).not.toHaveBeenCalled();
    expect(records).toEqual([]);
    expect(mockAfter).not.toHaveBeenCalled();
  });
});

describe("a handler that throws", () => {
  it("answers 500 without the message and logs the error once", async () => {
    const error = new Error("password=abc");

    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      throwing(error),
    )(requestOf(KEY));

    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"internal"}');
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(quotaHeaders(response)).toEqual(FIRST_CALL_QUOTA);
    expect(inspect([...response.headers])).not.toContain("password");
    expect(records).toEqual([
      { ...ACCEPTED_CALL, status: 500, outcome: "error" },
    ]);
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "[API] Handler failed",
        {
          operation: "organization.read",
          apiKeyId: "key-1",
          organizationId: "org-a",
          correlationId: "0190a000-0000-7000-8000-000000000001",
          error,
        },
      ],
    ]);
  });

  it.each<[string, Handler]>([
    [
      "before it returns a promise",
      () => {
        throw new Error("password=abc");
      },
    ],
    ["a value that is not an error", throwing("password=abc")],
    ["the notFound() of Next.js", () => notFound()],
  ])("%s also becomes 500", async (_name, handler) => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      handler,
    )(requestOf(KEY));

    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"internal"}');
    expect(records).toMatchObject([
      { status: 500, outcome: "error", refusal: false },
    ]);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });
});

describe("the answer of the handler", () => {
  it.each([
    [404, "failed"],
    [422, "invalid_input"],
    [403, "denied"],
    [401, "denied"],
    [429, "failed"],
    [503, "error"],
  ])(
    "%i is passed on and recorded as %s, not as a refusal",
    async (status, outcome) => {
      const response = await apiKeyRoute(
        ORGANIZATION_READ,
        answerWith(() => Response.json({ error: "own" }, { status })),
      )(requestOf(KEY));

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: "own" });
      expect(quotaHeaders(response)).toEqual(FIRST_CALL_QUOTA);
      expect(records).toEqual([{ ...ACCEPTED_CALL, status, outcome }]);
      expect(mockLogger.error).not.toHaveBeenCalled();
    },
  );

  it("204 keeps its empty body", async () => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      answerWith(() => new Response(null, { status: 204 })),
    )(requestOf(KEY));

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(records).toEqual([{ ...ACCEPTED_CALL, status: 204 }]);
  });

  it("cannot allow a cache to store it", async () => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      () => new Response("ok", { headers: { "Cache-Control": "public" } }),
    )(requestOf(KEY));

    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps its other headers, also two cookies", async () => {
    const headers = new Headers({ "X-Total": "3" });
    headers.append("Set-Cookie", "a=1");
    headers.append("Set-Cookie", "b=2");
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      () => new Response("ok", { headers }),
    )(requestOf(KEY));

    expect(response.headers.get("x-total")).toBe("3");
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });

  it("may be a redirect, whose headers are read-only", async () => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      answerWith(() => Response.redirect("https://example.com/")),
    )(requestOf(KEY));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://example.com/");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(quotaHeaders(response)).toEqual(FIRST_CALL_QUOTA);
    expect(records).toEqual([{ ...ACCEPTED_CALL, status: 302 }]);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });
});

describe("a disabled module", () => {
  it.each([
    ["api-keys, although the named module is on", [DELIVERIES_MODULE]],
    ["the named module, although api-keys is on", [API_KEYS_MODULE]],
  ])("%s: 404 with an empty body and no-store", async (_name, modules) => {
    const handler = vi.fn(() => new Response("ok"));
    const route = (await loadWithModules(...modules))(DELIVERIES_LIST, handler);

    for (const key of [KEY, null, "gato_project_live_unknown"]) {
      const response = await route(requestOf(key));

      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(quotaHeaders(response)).toEqual(NO_QUOTA);
      expect(response.headers.has("x-correlation-id")).toBe(false);
    }
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
    expect(records).toEqual([]);
    expect(mockAfter).not.toHaveBeenCalled();
  });

  it("counts no call of the key and no failure of the address", async () => {
    const disabled = (await loadWithModules(API_KEYS_MODULE))(
      DELIVERIES_LIST,
      okHandler,
    );
    await callTimes(3, () => disabled(requestOf(KEY)));
    await callTimes(61, () => disabled(requestOf(null)));
    const enabled = (await loadWithModules(API_KEYS_MODULE, DELIVERIES_MODULE))(
      DELIVERIES_LIST,
      okHandler,
    );

    const response = await enabled(requestOf(KEY));

    expect(response.status).toBe(200);
    expect(response.headers.get("ratelimit")).toBe('"default";a=299;w=60');
  });
});

describe("the write to the call log", () => {
  it("is only waited for in after(), which starts no write of its own", async () => {
    let settled = false;
    await apiKeyRoute(
      ORGANIZATION_READ,
      () => new Response("ok"),
    )(requestOf(KEY));

    expect(mockAfter).toHaveBeenCalledTimes(1);
    const waitForLog = mockAfter.mock.calls[0]?.[0] as () => Promise<void>;
    const waiting = waitForLog().then(() => {
      settled = true;
    });
    await pendingWork();
    expect(mockCreateMany).not.toHaveBeenCalled();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    await waiting;
    expect(mockCreateMany).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Record<string, unknown>, Handler]>([
    ["a refusal", { revokedAt: YESTERDAY }, okHandler],
    ["a failed handler", {}, throwing(new Error("boom"))],
  ])("is waited for once after %s", async (_name, overrides, handler) => {
    storedKey(overrides);
    await apiKeyRoute(ORGANIZATION_READ, handler)(requestOf(KEY));

    expect(records).toHaveLength(1);
    expect(mockAfter).toHaveBeenCalledTimes(1);
  });

  it("does not change the answer when after() throws", async () => {
    mockAfter.mockImplementation(() => {
      throw new Error("`after` was called outside a request scope");
    });

    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      okHandler,
    )(requestOf(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "org-a" });
    expect(records).toEqual([ACCEPTED_CALL]);
  });

  it("does not change a refusal when after() throws", async () => {
    storedKey({ revokedAt: YESTERDAY });
    mockAfter.mockImplementation(() => {
      throw new Error("`after` was called outside a request scope");
    });

    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      okHandler,
    )(requestOf(KEY));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "revoked" });
  });
});

describe("a database that fails in the key check", () => {
  it("gets 500 without the message, one log line, no handler and no record", async () => {
    const error = new Error("password=abc");
    mockFindUnique.mockRejectedValue(error);
    const handler = vi.fn(() => new Response("ok"));

    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      handler,
    )(requestOf(KEY));

    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"internal"}');
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-correlation-id")).toBe(
      "0190a000-0000-7000-8000-000000000001",
    );
    expect(quotaHeaders(response)).toEqual(NO_QUOTA);
    expect(inspect([...response.headers])).not.toContain("password");
    expect(handler).not.toHaveBeenCalled();
    expect(records).toEqual([]);
    expect(mockAfter).not.toHaveBeenCalled();
    expect(mockLogger.error.mock.calls).toEqual([
      [
        "[API] Key check failed",
        {
          operation: "organization.read",
          correlationId: "0190a000-0000-7000-8000-000000000001",
          error,
        },
      ],
    ]);
  });
});

describe("the x-correlation-id of the answer", () => {
  it.each<[string, number, Record<string, unknown>, Handler]>([
    ["an accepted call", 200, {}, okHandler],
    [
      "a 404 of the handler",
      404,
      {},
      () => Response.json({ error: "own" }, { status: 404 }),
    ],
    [
      "a redirect, whose headers are read-only",
      302,
      {},
      () => Response.redirect("https://example.com/"),
    ],
    ["a handler that throws", 500, {}, throwing(new Error("boom"))],
    ["a revoked key", 401, { revokedAt: YESTERDAY }, okHandler],
    ["a missing scope", 403, { scopes: ["deliveries:read"] }, okHandler],
  ])(
    "is the id of the caller and of the record for %s",
    async (_name, status, overrides, handler) => {
      storedKey(overrides);

      const response = await apiKeyRoute(
        ORGANIZATION_READ,
        handler,
      )(requestOf(KEY));

      expect(response.status).toBe(status);
      expect(response.headers.get("x-correlation-id")).toBe(
        "0190a000-0000-7000-8000-000000000001",
      );
      expect(records).toMatchObject([
        { correlationId: "0190a000-0000-7000-8000-000000000001" },
      ]);
    },
  );

  it.each([
    ["no key", null],
    ["an unknown key", "gato_project_live_unknown"],
  ])("is the id of the caller for %s", async (_name, key) => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      okHandler,
    )(requestOf(key));

    expect(response.status).toBe(401);
    expect(response.headers.get("x-correlation-id")).toBe(
      "0190a000-0000-7000-8000-000000000001",
    );
  });

  it("is the id of the caller for a key over its limit", async () => {
    const route = apiKeyRoute(WITH_EXPORT, okHandler);
    await callTimes(5, () => route(requestOf(KEY)));

    const response = await route(requestOf(KEY));

    expect(response.status).toBe(429);
    expect(response.headers.get("x-correlation-id")).toBe(
      "0190a000-0000-7000-8000-000000000001",
    );
  });

  it("is the id of the caller for a blocked address", async () => {
    const route = apiKeyRoute(ORGANIZATION_READ, okHandler);
    await callTimes(60, () => route(requestOf(null)));

    const response = await route(requestOf(KEY));

    expect(response.status).toBe(429);
    expect(response.headers.get("x-correlation-id")).toBe(
      "0190a000-0000-7000-8000-000000000001",
    );
  });

  it.each([
    ["sends none", null],
    ["sends an API key", KEY],
    ["sends other text", "order-17"],
  ])(
    "is a new UUID, also in the record, when the caller %s",
    async (_name, sent) => {
      const request = requestOf(KEY);
      request.headers.delete("x-correlation-id");
      if (sent !== null) {
        request.headers.set("x-correlation-id", sent);
      }

      const response = await apiKeyRoute(ORGANIZATION_READ, okHandler)(request);

      const answered = response.headers.get("x-correlation-id");
      expect(answered).toMatch(UUID);
      expect(records).toEqual([{ ...ACCEPTED_CALL, correlationId: answered }]);
      expect(inspect([...response.headers])).not.toContain("gato_project_live");
    },
  );

  it("does not return an API key sent as the id to a caller who is refused", async () => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      okHandler,
    )(requestOf(null, { "x-correlation-id": KEY }));

    expect(response.status).toBe(401);
    expect(response.headers.get("x-correlation-id")).toMatch(UUID);
  });

  it("cannot be set by the handler", async () => {
    const response = await apiKeyRoute(
      ORGANIZATION_READ,
      () => new Response("ok", { headers: { "X-Correlation-Id": "own-id" } }),
    )(requestOf(KEY));

    expect(response.headers.get("x-correlation-id")).toBe(
      "0190a000-0000-7000-8000-000000000001",
    );
  });
});
