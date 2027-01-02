import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { world, mockPrisma, mockLogger, mockGetSession } = vi.hoisted(() => {
  // WHY: better-auth answers 127.0.0.1 in tests, and Vitest sets both variables.
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TEST", "false");
  const state = {
    headers: new Headers(),
    modules: [] as unknown[],
    targets: [] as unknown[],
    links: [] as Record<string, unknown>[],
    queries: [] as Record<string, unknown>[],
    databaseError: null as Error | null,
  };
  return {
    world: state,
    mockPrisma: {
      $transaction: async () => {
        throw new Error("the attempt was not saved");
      },
      shareLink: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          state.queries.push(where);
          if (state.databaseError !== null) {
            throw state.databaseError;
          }
          return (
            state.links.find((row) =>
              Object.entries(where).every(([key, value]) => row[key] === value),
            ) ?? null
          );
        },
      },
    },
    mockLogger: {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    mockGetSession: vi.fn(),
  };
});

vi.mock("next/headers", () => ({ headers: async () => world.headers }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { options: {}, api: { getSession: mockGetSession } },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: async () => null,
}));
vi.mock("@/modules.data.generated", () => ({ modules: world.modules }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  get moduleShareTargets() {
    return world.targets;
  },
}));

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { readAuthoritativeSession } from "@/shared/lib/auth/request-auth";
import { addressLimiter } from "@/shared/lib/rate-limit/api-limiters";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import {
  formTarget,
  MALFORMED_TOKENS,
  moduleNamed,
  ORG_A,
  ORG_A_IN_TOKEN,
  ORG_B,
  ORG_B_IN_TOKEN,
  OTHER_SECRET,
  OTHER_SECRET_HASH,
  quoteTarget,
  SECRET,
  SECRET_HASH,
  targetsOf,
  TOKEN,
  WRONG_TOKEN,
} from "../../__tests__/share-links-fixture";
import { withShareLink } from "../../server";

const QUOTE = "quotes.version";
const NOW = new Date("2027-03-01T10:00:00.000Z");
const IN_A_DAY = new Date("2027-03-02T10:00:00.000Z");

let address = 0;

function visitFrom(ip: string | null): void {
  world.headers = new Headers(ip === null ? {} : { "x-forwarded-for": ip });
}

function newVisitor(): string {
  address += 1;
  const ip = `203.0.113.${address}`;
  visitFrom(ip);
  return ip;
}

function setModules(...keys: string[]): void {
  world.modules.splice(0, world.modules.length, ...keys.map(moduleNamed));
}

function link(overrides: Record<string, unknown> = {}) {
  return {
    id: "link-1",
    organizationId: ORG_A,
    target: QUOTE,
    targetId: "version-1",
    tokenHash: SECRET_HASH,
    expiresAt: IN_A_DAY,
    revokedAt: null,
    revokedById: null,
    createdById: null,
    createdAt: NOW,
    lastOpenedAt: null,
    ...overrides,
  };
}

function open(token: string = TOKEN, target: string = QUOTE) {
  return withShareLink({ token, target }, async () => "the quote");
}

async function openTimes(times: number, token?: string, target?: string) {
  for (let attempt = 0; attempt < times; attempt += 1) {
    await open(token, target).catch(() => undefined);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance"], now: NOW });
  newVisitor();
  setModules("share-links", "quotes");
  world.targets = [targetsOf("quotes", quoteTarget, formTarget)];
  world.links = [link()];
  world.queries = [];
  world.databaseError = null;
  mockGetSession.mockResolvedValue({
    user: { id: "user-of-b", role: "user" },
    session: { activeOrganizationId: ORG_B },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a working link", () => {
  it("is open and gives the answer of the page", async () => {
    expect(await open()).toEqual({ status: "open", value: "the quote" });
  });

  it("tells the page its id, organization and record, and nothing else", async () => {
    const answer = await withShareLink(
      { token: TOKEN, target: QUOTE },
      async (given) => given,
    );

    expect(answer).toEqual({
      status: "open",
      value: { id: "link-1", organizationId: ORG_A, targetId: "version-1" },
    });
  });

  it("is found by the organization and the hash of its token", async () => {
    await open();

    expect(world.queries).toEqual([
      { organizationId: ORG_A, tokenHash: SECRET_HASH },
    ]);
  });

  it("runs the page in the organization of the row, also after an await", async () => {
    const answer = await withShareLink(
      { token: TOKEN, target: QUOTE },
      async () => {
        const before = currentRequestOrganization();
        await Promise.resolve();
        return [before, currentRequestOrganization()];
      },
    );

    expect(answer).toEqual({ status: "open", value: [ORG_A, ORG_A] });
    expect(currentRequestOrganization()).toBeUndefined();
  });

  it("trusts the organization of the row, not the one in the token", async () => {
    vi.spyOn(mockPrisma.shareLink, "findFirst").mockResolvedValueOnce(
      link({ organizationId: ORG_B }),
    );
    const answer = await withShareLink(
      { token: TOKEN, target: QUOTE },
      async ({ organizationId }) => [
        organizationId,
        currentRequestOrganization(),
      ],
    );

    expect(answer).toEqual({ status: "open", value: [ORG_B, ORG_B] });
  });

  it("gives the data of A to a signed-in member of B", async () => {
    await expect(readAuthoritativeSession()).resolves.toMatchObject({
      session: { activeOrganizationId: ORG_B },
    });

    expect(
      await withShareLink({ token: TOKEN, target: QUOTE }, async () =>
        currentRequestOrganization(),
      ),
    ).toEqual({ status: "open", value: ORG_A });
  });

  it.each([
    ["getOrgContext", getOrgContext],
    ["readAuthoritativeSession", readAuthoritativeSession],
  ])("has no session for %s of the page", async (_name, read) => {
    await expect(
      withShareLink({ token: TOKEN, target: QUOTE }, async () => {
        await Promise.resolve();
        return read();
      }),
    ).rejects.toMatchObject({
      name: "NoSessionHereError",
      message: expect.stringContaining("no session here"),
    });
  });

  it("gives the session back after the page", async () => {
    await open();

    await expect(readAuthoritativeSession()).resolves.toMatchObject({
      user: { id: "user-of-b" },
    });
  });
});

describe("a closed link", () => {
  const closed = { status: "closed" };

  it("is one with the organization B in place of A", async () => {
    world.links.push(
      link({
        id: "link-of-b",
        organizationId: ORG_B,
        tokenHash: OTHER_SECRET_HASH,
      }),
    );

    expect(await open(`${ORG_B_IN_TOKEN}${SECRET}`)).toEqual(closed);
    expect(await open(`${ORG_A_IN_TOKEN}${OTHER_SECRET}`)).toEqual(closed);
    expect(await open(`${ORG_B_IN_TOKEN}${OTHER_SECRET}`)).toMatchObject({
      status: "open",
    });
  });

  it("is one with one character of the secret changed", async () => {
    expect(await open(WRONG_TOKEN)).toEqual(closed);
  });

  it.each(MALFORMED_TOKENS)("is %s, without a query", async (_label, token) => {
    expect(await open(token)).toEqual(closed);
    expect(world.queries).toEqual([]);
  });

  it("is a value that is not text, without a query", async () => {
    expect(await open([TOKEN] as unknown as string)).toEqual(closed);
    expect(world.queries).toEqual([]);
  });

  it("is one that ends at this moment, and open one millisecond earlier", async () => {
    world.links = [link({ expiresAt: new Date("2027-03-01T10:00:00.000Z") })];
    expect(await open()).toEqual(closed);

    world.links = [link({ expiresAt: new Date("2027-03-01T10:00:00.001Z") })];
    expect(await open()).toMatchObject({ status: "open" });
  });

  it("is one that ended long ago", async () => {
    world.links = [link({ expiresAt: new Date("2020-01-01T00:00:00.000Z") })];

    expect(await open()).toEqual(closed);
  });

  it("is a revoked one, although its end is in the future", async () => {
    world.links = [link({ revokedAt: new Date("2027-02-01T00:00:00.000Z") })];

    expect(await open()).toEqual(closed);
  });

  it.each([
    ["ended", { expiresAt: NOW }],
    ["was revoked", { revokedAt: NOW }],
  ])(
    "is one that %s, also when the attempt cannot be saved, with its id in the log",
    async (_label, fields) => {
      world.links = [link(fields)];

      expect(await open()).toEqual(closed);

      const lines = Object.values(mockLogger).flatMap(({ mock }) => mock.calls);
      expect(JSON.stringify(lines)).toContain("link-1");
    },
  );

  it("is a link of a form on the page of a quote, and the other way round", async () => {
    expect(await open(TOKEN, "quotes.form")).toEqual(closed);

    world.links = [link({ target: "quotes.form" })];
    expect(await open()).toEqual(closed);
    expect(await open(TOKEN, "quotes.form")).toMatchObject({ status: "open" });
  });

  it("never runs the page", async () => {
    const page = vi.fn(async () => "the quote");
    const visits: [Record<string, unknown>[], string, string][] = [
      [[link()], WRONG_TOKEN, QUOTE],
      [[link()], "short", QUOTE],
      [[link()], TOKEN, "quotes.form"],
      [[link({ expiresAt: NOW })], TOKEN, QUOTE],
      [[link({ revokedAt: NOW })], TOKEN, QUOTE],
    ];
    for (const [links, token, target] of visits) {
      world.links = links;
      await withShareLink({ token, target }, page);
    }

    expect(page).not.toHaveBeenCalled();
  });

  it("is each link while the module is off, without a query", async () => {
    setModules("quotes");

    expect(await open()).toEqual(closed);
    expect(world.queries).toEqual([]);
  });

  it("is each link of a feature that is off, without a query", async () => {
    setModules("share-links");
    world.targets = [];

    expect(await open()).toEqual(closed);
    expect(world.queries).toEqual([]);
  });
});

describe("a mistake in the code of a page", () => {
  it("is refused when its feature is on and has no such target", async () => {
    await expect(open(TOKEN, "quotes.versions")).rejects.toMatchObject({
      name: "ShareLinkError",
      message: expect.stringContaining("quotes.versions"),
    });
    expect(world.queries).toEqual([]);
  });

  it("goes on to the caller when the page throws", async () => {
    const failure = new Error("the page failed");

    await expect(
      withShareLink({ token: TOKEN, target: QUOTE }, async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
  });

  it("is not hidden as a closed link when the database fails", async () => {
    world.databaseError = new Error("database down");

    await expect(open()).rejects.toThrow("database down");
  });
});

describe("the limit of failed attempts", () => {
  it("stops the address after 60 wrong tokens in a minute, also with a good one", async () => {
    await openTimes(59, WRONG_TOKEN);
    expect(await open()).toMatchObject({ status: "open" });

    await openTimes(1, WRONG_TOKEN);
    expect(await open()).toEqual({ status: "limited", retryAfterSeconds: 60 });
    expect(await open(WRONG_TOKEN)).toEqual({
      status: "limited",
      retryAfterSeconds: 60,
    });
  });

  it("does not ask the database or run the page for a stopped address", async () => {
    await openTimes(60, WRONG_TOKEN);
    world.queries = [];
    const page = vi.fn(async () => "the quote");
    await withShareLink({ token: TOKEN, target: QUOTE }, page);

    expect(world.queries).toEqual([]);
    expect(page).not.toHaveBeenCalled();
  });

  it("ends a minute after the first wrong token, also when the address keeps trying", async () => {
    await openTimes(60, WRONG_TOKEN);
    vi.advanceTimersByTime(33_000);
    expect(await open()).toEqual({ status: "limited", retryAfterSeconds: 27 });
    await openTimes(60, WRONG_TOKEN);

    vi.advanceTimersByTime(27_000);
    expect(await open()).toMatchObject({ status: "open" });
  });

  it("does not stop another address", async () => {
    const stopped = newVisitor();
    await openTimes(60, WRONG_TOKEN);
    newVisitor();
    expect(await open()).toMatchObject({ status: "open" });

    visitFrom(stopped);
    expect(await open()).toMatchObject({ status: "limited" });
  });

  it("counts good tokens of another target", async () => {
    await openTimes(60, TOKEN, "quotes.form");

    expect(await open()).toMatchObject({ status: "limited" });
  });

  it("answers a malformed token from a stopped address as closed", async () => {
    await openTimes(60, WRONG_TOKEN);

    expect(await open("short")).toEqual({ status: "closed" });
  });

  it.each<[string, () => void, string, string]>([
    ["malformed tokens", () => undefined, "short", QUOTE],
    ["openings of a working link", () => undefined, TOKEN, QUOTE],
    [
      "attempts on an expired link",
      () => {
        world.links = [link({ expiresAt: NOW })];
      },
      TOKEN,
      QUOTE,
    ],
    [
      "attempts on a revoked link",
      () => {
        world.links = [link({ revokedAt: NOW })];
      },
      TOKEN,
      QUOTE,
    ],
    [
      "failures of the database",
      () => {
        world.databaseError = new Error("database down");
      },
      TOKEN,
      QUOTE,
    ],
    ["unknown targets", () => undefined, TOKEN, "quotes.versions"],
  ])("does not count %s", async (_label, prepare, token, target) => {
    prepare();
    await openTimes(61, token, target);
    world.links = [link()];
    world.databaseError = null;

    expect(await open()).toMatchObject({ status: "open" });
  });

  it("does not count errors of the page", async () => {
    for (let attempt = 0; attempt < 61; attempt += 1) {
      await withShareLink({ token: TOKEN, target: QUOTE }, async () => {
        throw new Error("the page failed");
      }).catch(() => undefined);
    }

    expect(await open()).toMatchObject({ status: "open" });
  });

  it("is off for a visitor without a trusted address", async () => {
    visitFrom(null);
    await openTimes(61, WRONG_TOKEN);

    expect(await open()).toMatchObject({ status: "open" });
  });
});

describe("a failed attempt", () => {
  it("is in the log as a call without a valid link, with its address", async () => {
    const ip = newVisitor();
    await open(WRONG_TOKEN);

    expect(mockLogger.warn.mock.calls).toEqual([
      [
        "[SHARE LINKS] Calls without a valid link",
        { address: ip, reason: "invalid", count: 1 },
      ],
    ]);
  });

  it("has a counter and a log of share links, apart from other modules", async () => {
    const ip = newVisitor();
    await openTimes(60, WRONG_TOKEN);
    const rule = { windowSeconds: 60, max: 60 };
    const shared = globalThis as { [key: symbol]: unknown };

    expect(
      await addressLimiter().peek(`address:${ip}:share-link-failures`, rule),
    ).toMatchObject({ allowed: false });
    expect(shared[Symbol.for("gatojs.share-links.failure-log")]).toSatisfy(
      (callers) => callers instanceof Map && callers.has(ip),
    );
  });
});

describe("the log", () => {
  it("never has a token, a secret, a hash or a path with a token", async () => {
    await open();
    await openTimes(60, WRONG_TOKEN);
    await open();
    newVisitor();
    await open("short");
    await open(TOKEN, "quotes.form");
    await open(TOKEN, "quotes.versions").catch(() => undefined);
    world.links = [link({ revokedAt: NOW })];
    await open();
    world.links = [link({ expiresAt: NOW })];
    await open();
    visitFrom(null);
    await open(WRONG_TOKEN);
    await open();

    const lines = Object.values(mockLogger).flatMap(({ mock }) => mock.calls);
    const text = lines
      .flat()
      .map((part) =>
        part instanceof Error ? `${part.stack}` : JSON.stringify(part),
      )
      .join("\n");

    expect(lines.length).toBeGreaterThan(0);
    for (const secret of [
      TOKEN,
      SECRET,
      SECRET_HASH,
      OTHER_SECRET,
      OTHER_SECRET_HASH,
      "/shared/",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
