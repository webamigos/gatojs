import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.hoisted(() => {
  process.env.MCP_ALLOWED_ORIGINS =
    "https://claude.ai,https://inspector.example";
});
vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/features/mcp/services/server-factory", async () => {
  const { createProbeServer } = await import("./mcp-probe-fixture");
  return { createMcpServer: createProbeServer };
});

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import type { World } from "./consent-world-fixture";
import { seenCalls } from "./mcp-probe-fixture";
import {
  callMcp,
  CHALLENGE_WITHOUT_TOKEN,
  expectForbidden,
  expectUnauthorized,
  loadRoute,
  oldClientCall,
  PROBE_CALL,
  requestTo,
  seedWorldOfTheEndpoint,
  type CallOptions,
} from "./mcp-route-fixture";
import { tokenFor, type Holder } from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const NEW_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ONE_MIB = 1_048_576;

let world: World;
let holder: Holder;
let token: string;
let logs: LogCapture | undefined;

function probeCallOf(bytes: number): string {
  const empty = JSON.stringify({
    ...PROBE_CALL,
    params: { ...PROBE_CALL.params, arguments: { note: "" } },
  });
  return empty.replace(
    '"note":""',
    `"note":"${"x".repeat(bytes - empty.length)}"`,
  );
}

function streamOf(text: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let start = 0; start < bytes.length; start += 65_536) {
        controller.enqueue(bytes.slice(start, start + 65_536));
      }
      controller.close();
    },
  });
}

async function callOldClient(options: CallOptions): Promise<Response> {
  const request = requestTo("POST", options);
  request.headers.delete("mcp-method");
  request.headers.delete("mcp-name");
  request.headers.set("mcp-protocol-version", "2025-06-18");
  return (await loadRoute()).POST(request);
}

beforeEach(async () => {
  world = await seedWorldOfTheEndpoint();
  holder = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(holder);
  token = await tokenFor(holder);
});

afterEach(() => {
  logs?.restore();
  logs = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the Origin of a call", () => {
  it.each([
    "https://evil.example",
    "null",
    "http://localhost:3001",
    "https://localhost:3000",
    "http://localhost:3000.evil.example",
    "https://claude.ai.evil.example",
    "https://evil.example/https://claude.ai",
    "http://claude.ai",
  ])("%s is refused, also with a valid token", async (origin) => {
    const response = await callMcp({ token, headers: { origin } });

    expect(response.headers.has("access-control-allow-origin")).toBe(false);
    await expectForbidden(response);
    expect(seenCalls).toEqual([]);
  });

  it("is refused before the token is read", async () => {
    await expectForbidden(
      await callMcp({ headers: { origin: "https://evil.example" } }),
    );
  });

  it.each<Record<string, string>>([{}, { origin: "http://localhost:3000" }])(
    "passes without CORS headers for %j",
    async (headers) => {
      const response = await callMcp({ token, headers });

      expect(response.status).toBe(200);
      expect(response.headers.has("access-control-allow-origin")).toBe(false);
    },
  );

  it.each(["https://claude.ai", "https://inspector.example"])(
    "%s is listed, so the page may read the answer",
    async (origin) => {
      const response = await callMcp({ token, headers: { origin } });

      expect(response.status).toBe(200);
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.has("access-control-allow-credentials")).toBe(
        false,
      );
      expect(response.headers.get("vary")?.toLowerCase()).toContain("origin");
    },
  );

  it("that is listed may also read where to connect", async () => {
    const response = await callMcp({
      headers: { origin: "https://claude.ai" },
    });

    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://claude.ai",
    );
    expect(response.headers.get("access-control-expose-headers")).toBe(
      "WWW-Authenticate, Retry-After, X-Correlation-Id",
    );
    await expectUnauthorized(response, CHALLENGE_WITHOUT_TOKEN);
  });
});

describe("the Host of a call", () => {
  it.each<Record<string, string>>([
    { host: "evil.example" },
    { host: "evil.example:3000" },
    { host: "localhost" },
    { host: "localhost:3001" },
    { host: "localhost:3000.evil.example" },
    { host: "localhost:3000@evil.example" },
    { host: "evil.example", "x-forwarded-host": "localhost:3000" },
    { host: "evil.example", forwarded: "host=localhost:3000" },
  ])("is refused for %j, also with a valid token", async (headers) => {
    await expectForbidden(await callMcp({ token, headers }));
    expect(seenCalls).toEqual([]);
  });

  it("is refused when it is missing", async () => {
    const request = requestTo("POST", { token });
    request.headers.delete("host");

    await expectForbidden(await (await loadRoute()).POST(request));
    expect(seenCalls).toEqual([]);
  });

  it("is the address of the app, whatever address the server sees", async () => {
    const response = await callMcp({
      token,
      url: "http://internal:3000/api/mcp",
      headers: { host: "LOCALHOST:3000" },
    });

    expect(response.status).toBe(200);
  });
});

describe("the other methods", () => {
  it.each(["GET", "DELETE"] as const)(
    "%s answers 405, with and without a token",
    async (method) => {
      const route = await loadRoute();

      for (const request of [requestTo(method), requestTo(method, { token })]) {
        const response = await route[method](request);
        expect(response.status).toBe(405);
        expect(response.headers.get("allow")).toBe("POST, OPTIONS");
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
      expect(seenCalls).toEqual([]);
    },
  );

  it("OPTIONS tells a listed site what it may send", async () => {
    const response = await (
      await loadRoute()
    ).OPTIONS(
      requestTo("OPTIONS", { headers: { origin: "https://claude.ai" } }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://claude.ai",
    );
    expect(response.headers.get("allow")).toBe("POST, OPTIONS");
    expect(response.headers.get("access-control-allow-methods")).toBe("POST");
    expect(response.headers.get("access-control-allow-headers")).toBe(
      "Authorization, Content-Type, DPoP, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
    );
  });

  it.each(["https://evil.example", "null", "http://localhost:3000"])(
    "OPTIONS allows nothing to %s",
    async (origin) => {
      const response = await (
        await loadRoute()
      ).OPTIONS(requestTo("OPTIONS", { headers: { origin } }));

      expect(
        [...response.headers.keys()].filter((name) =>
          name.startsWith("access-control-allow"),
        ),
      ).toEqual([]);
    },
  );
});

describe("the correlation id", () => {
  it.each([
    "0190a000-0000-7000-8000-000000000001",
    "4bf92f3577b34da6a3ce929d0e0e4736",
  ])("%s comes back and reaches the tool", async (id) => {
    const response = await callMcp({
      token,
      headers: { "x-correlation-id": id },
    });

    expect(response.headers.get("x-correlation-id")).toBe(id);
    expect(seenCalls.map(({ principal }) => principal?.correlationId)).toEqual([
      id,
    ]);
  });

  it.each(["abc-1", "a b", "gato_live_abc", ""])(
    "%j is replaced by a new one and stays out of the log",
    async (sent) => {
      logs = captureLogs();

      const accepted = await callMcp({
        token,
        headers: { "x-correlation-id": sent },
      });
      await prisma.oauthConsent.deleteMany({
        where: { clientId: holder.clientId },
      });
      const refused = await callMcp({
        token,
        headers: { "x-correlation-id": sent },
      });

      const id = accepted.headers.get("x-correlation-id");
      expect(id).toMatch(NEW_ID);
      expect(
        seenCalls.map(({ principal }) => principal?.correlationId),
      ).toEqual([id]);
      expect(refused.status).toBe(403);
      if (sent !== "") {
        expect(inspect(logs.records, { depth: 10 })).not.toContain(sent);
      }
    },
  );
});

describe("the two generations of clients", () => {
  it("a client pinned to 2026-07-28 reaches the tool", async () => {
    const request = requestTo("POST", { token });
    expect(request.headers.get("mcp-protocol-version")).toBe("2026-07-28");

    const response = await (await loadRoute()).POST(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: 1,
      result: {
        content: [
          { type: "text", text: `${world.basiaId} in ${world.alfaId}` },
        ],
      },
    });
    expect(seenCalls).toHaveLength(1);
  });

  it("a client with the old handshake connects and reaches the tool", async () => {
    const connected = await callOldClient({
      token,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        },
      }),
    });
    const called = await callOldClient({
      token,
      body: JSON.stringify(oldClientCall(2)),
    });

    expect(connected.status).toBe(200);
    expect(await connected.text()).toContain('"protocolVersion":"2025-06-18"');
    expect(called.status).toBe(200);
    expect(await called.text()).toContain(
      `${world.basiaId} in ${world.alfaId}`,
    );
    expect(seenCalls).toHaveLength(1);
  });
});

describe("the body of a call", () => {
  it("may have 1 MiB", async () => {
    const body = probeCallOf(ONE_MIB);
    expect(body).toHaveLength(1_048_576);

    expect((await callMcp({ token, body })).status).toBe(200);
    expect(seenCalls).toHaveLength(1);
  });

  it("is refused with one byte more, and no tool runs", async () => {
    const body = probeCallOf(ONE_MIB + 1);

    for (const sent of [body, streamOf(body)]) {
      const response = await callMcp({ token, body: sent });
      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({ error: "too_large" });
    }
    expect(seenCalls).toEqual([]);
  });

  it("holds one call, so a list of calls cannot pass the limit of calls", async () => {
    const response = await callOldClient({
      token,
      body: JSON.stringify([oldClientCall(1), oldClientCall(2)]),
    });
    await response.text();

    expect(response.status).toBe(400);
    expect(seenCalls).toEqual([]);
  });

  it.each(["{", "", "null", "5", '"text"'])(
    "%j gets an error of the caller",
    async (body) => {
      const response = await callMcp({ token, body });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_request" });
      expect(seenCalls).toEqual([]);
    },
  );

  it("may take longer than a second to arrive", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(PROBE_CALL));
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(bytes.slice(0, 20));
        await new Promise((resolve) => setTimeout(resolve, 1300));
        controller.enqueue(bytes.slice(20));
        controller.close();
      },
    });

    expect((await callMcp({ token, body })).status).toBe(200);
    expect(seenCalls).toHaveLength(1);
  });
});

describe("a body that never ends", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is refused with 408 after 15 seconds, and no tool runs", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const cancelled = vi.fn();
    let started = () => {};
    const reading = new Promise<void>((resolve) => {
      started = resolve;
    });
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          controller.enqueue(new TextEncoder().encode('{"jsonrpc":'));
          started();
          return new Promise(() => {});
        },
        cancel: cancelled,
      },
      { highWaterMark: 0 },
    );
    const answer = callMcp({ token, body });
    await reading;
    await vi.advanceTimersByTimeAsync(15_000);
    vi.useRealTimers();

    const response = await Promise.race([
      answer,
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), 2000);
      }),
    ]);

    expect(response?.status).toBe(408);
    expect(await response?.json()).toEqual({ error: "timeout" });
    expect(response?.headers.get("cache-control")).toBe("no-store");
    expect(cancelled).toHaveBeenCalledOnce();
    expect(seenCalls).toEqual([]);
  });
});

describe("the log", () => {
  it("holds no token of an accepted or a refused call", async () => {
    logs = captureLogs();
    const other = await tokenFor(holder, { aud: "https://other.example/" });
    const withoutGrant = await tokenFor({
      ...holder,
      organizationId: world.betaId,
    });

    const answers = await Promise.all(
      [token, other, withoutGrant, "gato_live_abcSecret"].map((sent) =>
        callMcp({ token: sent }),
      ),
    );

    expect(answers.map(({ status }) => status)).toEqual([200, 401, 403, 401]);
    const printed = inspect(logs.records, { depth: 10 });
    for (const secret of [token, other, withoutGrant, "gato_live_abcSecret"]) {
      expect(printed).not.toContain(secret);
    }
  });
});
