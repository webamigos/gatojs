import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.hoisted(() => {
  vi.stubEnv("REDIS_URL", "");
});

vi.mock("@/gato.config", () => ({
  default: {
    auth: { magicLink: true },
    security: { requestTenantGuard: "error" },
  },
}));

vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: { auth: { magicLink: true } },
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { GET, POST } from "@/app/api/auth/[...all]/route";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-20T10:00:00.000Z");
const FIFTY_NINE_SECONDS_LATER = new Date("2026-12-20T10:00:59.000Z");
const A_MINUTE_LATER = new Date("2026-12-20T10:01:00.000Z");
const IN_FIFTEEN_MINUTES = new Date("2026-12-20T10:15:00.000Z");

const TOKEN = "fixture-token-fetch-site";
const TOKEN_IDENTIFIER =
  "magic-link:zagA2Uk4MXCbmXgbvYok0YeH4sHnIM9C84HGGZBs2zA";

const EN_SIGN_IN = "errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link";
const INVALID_LOCATION =
  "http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN";
const LIMITED_LOCATION =
  "http://localhost:3000/en/sign-in?method=magic-link&error=RATE_LIMITED";
const FALLBACK_LOCATION =
  "http://localhost:3000/sign-in?method=magic-link&error=RATE_LIMITED";
const LIMITED_BODY = {
  message: "Too many requests. Please try again later.",
};

function open(ip: string, token = "wrong", query = EN_SIGN_IN) {
  return GET(
    new Request(
      `${ORIGIN}/api/auth/magic-link/verify?token=${token}&callbackURL=%2Fen%2Fsettings&${query}`,
      { headers: { "x-forwarded-for": ip } },
    ),
  );
}

function post(ip: string, path: string, body: Record<string, unknown>) {
  return POST(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "x-forwarded-for": ip,
      },
      body: JSON.stringify(body),
    }),
  );
}

async function openThirtyTimes(ip: string): Promise<Response[]> {
  const responses: Response[] = [];
  while (responses.length < 30) {
    responses.push(await open(ip));
  }
  return responses;
}

function locationOf(response: Response) {
  return response.headers.get("location");
}

beforeAll(async () => {
  vi.unstubAllEnvs();
  (await auth.$context).rateLimit.enabled = true;
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const known = await createUser({ email: "known@example.com" });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: known.id, role: "owner" }],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("opening magic links from one IP", () => {
  it("lets 30 through as today and sends the 31st to the sign-in page", async () => {
    const responses = await openThirtyTimes("198.51.100.11");
    const limited = await open("198.51.100.11");

    expect(responses).toHaveLength(30);
    expect(new Set(responses.map((response) => response.status))).toEqual(
      new Set([302]),
    );
    expect(new Set(responses.map(locationOf))).toEqual(
      new Set([INVALID_LOCATION]),
    );
    expect(limited.status).toBe(302);
    expect(locationOf(limited)).toBe(LIMITED_LOCATION);
    expect(limited.headers.get("cache-control")).toBe("no-store");
    expect(limited.headers.get("x-retry-after")).toBe("60");
  });

  it("limits for 60 seconds: still at 59, open again at 60", async () => {
    await openThirtyTimes("198.51.100.12");

    vi.setSystemTime(FIFTY_NINE_SECONDS_LATER);
    const stillLimited = await open("198.51.100.12");
    vi.setSystemTime(A_MINUTE_LATER);
    const openAgain = await open("198.51.100.12");

    expect(locationOf(stillLimited)).toBe(LIMITED_LOCATION);
    expect(locationOf(openAgain)).toBe(INVALID_LOCATION);
  });

  it("does not use up the token of a limited request: the same link signs in after the window", async () => {
    await prisma.verification.create({
      data: {
        identifier: TOKEN_IDENTIFIER,
        value: JSON.stringify({
          type: "magic-link",
          email: "known@example.com",
          name: "known",
        }),
        expiresAt: IN_FIFTEEN_MINUTES,
      },
    });
    await openThirtyTimes("198.51.100.13");

    const limited = await open("198.51.100.13", TOKEN);

    expect(locationOf(limited)).toBe(LIMITED_LOCATION);
    expect(limited.headers.get("set-cookie")).toBeNull();
    expect(await prisma.session.count()).toBe(0);

    vi.setSystemTime(A_MINUTE_LATER);
    const signedIn = await open("198.51.100.13", TOKEN);

    expect(signedIn.status).toBe(302);
    expect(locationOf(signedIn)).toBe("http://localhost:3000/en/settings");
    expect(
      await prisma.session.count({
        where: { user: { email: "known@example.com" } },
      }),
    ).toBe(1);
  });

  it.each([
    [
      "on another origin",
      "198.51.100.14",
      "errorCallbackURL=https%3A%2F%2Fevil.example%2Fx",
    ],
    ["that is missing", "198.51.100.15", ""],
  ])(
    "sends a limited request with an error callback %s to the default sign-in page",
    async (_case, ip, query) => {
      await openThirtyTimes(ip);

      const limited = await open(ip, "wrong", query);

      expect(limited.status).toBe(302);
      expect(locationOf(limited)).toBe(FALLBACK_LOCATION);
    },
  );

  it("counts another IP on its own", async () => {
    await openThirtyTimes("198.51.100.16");

    const limited = await open("198.51.100.16");
    const other = await open("198.51.100.17");

    expect(locationOf(limited)).toBe(LIMITED_LOCATION);
    expect(locationOf(other)).toBe(INVALID_LOCATION);
  });
});

describe("limited answers that stay JSON", () => {
  it("lets 5 link requests through and answers the 6th with 429", async () => {
    const path = "/sign-in/magic-link";
    const ip = "198.51.100.21";
    const responses = [
      await post(ip, path, { email: "nobody1@example.com" }),
      await post(ip, path, { email: "nobody2@example.com" }),
      await post(ip, path, { email: "nobody3@example.com" }),
      await post(ip, path, { email: "nobody4@example.com" }),
      await post(ip, path, { email: "nobody5@example.com" }),
    ];
    const limited = await post(ip, path, { email: "nobody6@example.com" });

    expect(responses.map((response) => response.status)).toEqual([
      200, 200, 200, 200, 200,
    ]);
    expect(limited.status).toBe(429);
    expect(locationOf(limited)).toBeNull();
    expect(await limited.json()).toEqual(LIMITED_BODY);
  });

  it("answers a limited GET of another auth path with 429", async () => {
    const getSession = () =>
      GET(
        new Request(`${ORIGIN}/api/auth/get-session?${EN_SIGN_IN}`, {
          headers: { "x-forwarded-for": "198.51.100.22" },
        }),
      );
    for (let sent = 0; sent < 100; sent += 1) {
      await getSession();
    }

    const limited = await getSession();

    expect(limited.status).toBe(429);
    expect(locationOf(limited)).toBeNull();
    expect(await limited.json()).toEqual(LIMITED_BODY);
  });

  it("answers a limited POST of the verify path with 429", async () => {
    await openThirtyTimes("198.51.100.23");

    const limited = await post(
      "198.51.100.23",
      `/magic-link/verify?token=wrong&${EN_SIGN_IN}`,
      {},
    );

    expect(limited.status).toBe(429);
    expect(locationOf(limited)).toBeNull();
    expect(await limited.json()).toEqual(LIMITED_BODY);
  });
});
