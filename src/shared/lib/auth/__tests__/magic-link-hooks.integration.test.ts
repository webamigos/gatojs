import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { envOverrides } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
}));

vi.mock("@/gato.config", () => ({
  default: {
    auth: { magicLink: true },
    security: { requestTenantGuard: "error" },
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  return {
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
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { magicLinkEmailForToken } from "@/shared/lib/auth/magic-link-preview";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-20T10:00:00.000Z");
const IN_FIFTEEN_MINUTES = new Date("2026-12-20T10:15:00.000Z");
const PASSWORD = "owner-password-123";
const INV_A = "11111111-1111-4111-8111-111111111111";
const NOT_JSON_TOKEN = "fixture-token-not-json";
const NOT_JSON_IDENTIFIER =
  "magic-link:yxbjQR8YEHQGxVtJRzLxKVDhqcj0n8TMp9R3HL4Fulg";

let orgA: string;
let logs: LogCapture | null = null;

function post(
  path: string,
  body: unknown,
  cookie = "NEXT_LOCALE=en",
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
}

function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .join("; ");
}

async function answerOf(response: Response) {
  const text = await response.text();
  return {
    status: response.status,
    body: text === "" ? null : (JSON.parse(text) as unknown),
  };
}

function errorRecords(message: string) {
  return (logs?.records ?? []).filter((record) => record.message === message);
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = false;
  envOverrides.MULTI_ORG = false;
  mailCapture.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com" });
  const org = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  orgA = org.id;
  const context = await auth.$context;
  await prisma.account.create({
    data: {
      userId: owner.id,
      accountId: owner.id,
      providerId: "credential",
      password: await context.password.hash(PASSWORD),
    },
  });
  await createUser({ email: "known@example.com" });
  await prisma.invitation.create({
    data: {
      id: INV_A,
      organizationId: orgA,
      inviterId: owner.id,
      email: "invited@example.com",
      role: "member",
      status: "pending",
      expiresAt: new Date("2026-12-27T00:00:00.000Z"),
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
    },
  });
});

afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 200));
  vi.restoreAllMocks();
  logs?.restore();
  logs = null;
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("password sign-in with magic link on", () => {
  it("a wrong password still answers 401 INVALID_EMAIL_OR_PASSWORD as JSON, not a redirect", async () => {
    const response = await post("/sign-in/email", {
      email: "owner@example.com",
      password: "not-the-password-1",
    });

    expect(response.headers.get("location")).toBeNull();
    expect(await answerOf(response)).toEqual({
      status: 401,
      body: expect.objectContaining({ code: "INVALID_EMAIL_OR_PASSWORD" }),
    });
  });
});

describe("password sign-up with magic link on", () => {
  beforeEach(() => {
    envOverrides.AUTH_PUBLIC_SIGNUP = true;
    envOverrides.MULTI_ORG = true;
  });

  it("keeps the name the form sent instead of the address's local part", async () => {
    const response = await post("/sign-up/email", {
      email: "jan.kowalski@example.com",
      password: "a-long-password-123",
      name: "Jan Kowalski",
    });

    expect(response.status).toBe(200);
    expect(
      await prisma.user.findUnique({
        where: { email: "jan.kowalski@example.com" },
        select: { name: true },
      }),
    ).toEqual({ name: "Jan Kowalski" });
  });
});

describe("a path that needs an authoritative session, with magic link on", () => {
  it("refuses a cookie-cached session whose row is gone with 401 SESSION_EXPIRED and creates no invitation", async () => {
    const signedIn = await post("/sign-in/email", {
      email: "owner@example.com",
      password: PASSWORD,
    });
    expect(signedIn.status).toBe(200);
    const tokenCookie = cookiesFrom(signedIn);
    const warmed = await auth.handler(
      new Request(`${ORIGIN}/api/auth/get-session`, {
        headers: { cookie: tokenCookie },
      }),
    );
    expect(warmed.status).toBe(200);
    const staleCookie = [tokenCookie, cookiesFrom(warmed)].join("; ");
    await prisma.session.deleteMany({});

    const response = await post(
      "/organization/invite-member",
      { email: "new@example.com", role: "member", organizationId: orgA },
      staleCookie,
    );

    expect(response.status).toBe(401);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "SESSION_EXPIRED",
    );
    expect(
      await prisma.invitation.count({ where: { email: "new@example.com" } }),
    ).toBe(0);
  });
});

describe("a magic link request without an email", () => {
  it("answers 400 for an empty body and mails nothing", async () => {
    const response = await post("/sign-in/magic-link", {});

    expect(response.status).toBe(400);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(
      mailCapture.sent.filter(
        (entry) => entry.templateId === "auth.magic-link",
      ),
    ).toEqual([]);
  });
});

describe("a magic link request whose detached work fails", () => {
  it("answers 200 { status: true } and logs the masked address when the invitation-hint write fails", async () => {
    logs = captureLogs();
    const create = prisma.verification.create.bind(prisma.verification);
    vi.spyOn(prisma.verification, "create").mockImplementation(((args: {
      data: { identifier: string };
    }) => {
      if (args.data.identifier.startsWith("magic-link-invitation:")) {
        return Promise.reject(new RangeError("hint write failed"));
      }
      return create(args as never);
    }) as never);

    const response = await post("/sign-in/magic-link", {
      email: "invited@example.com",
      callbackURL: `/accept-invitation/${INV_A}`,
    });

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    await vi.waitFor(
      () =>
        expect(errorRecords("[AUTH] Sign-in link not delivered")).toEqual([
          expect.objectContaining({
            level: "error",
            attributes: expect.objectContaining({
              to: "in*****@example.com",
              err: "RangeError",
            }),
          }),
        ]),
      { timeout: 4000 },
    );
  });

  it("answers 200 { status: true } and logs the request failure when the eligibility read throws", async () => {
    logs = captureLogs();
    vi.spyOn(prisma.user, "findUnique").mockImplementation((() =>
      Promise.reject(new SyntaxError("eligibility read failed"))) as never);

    const response = await post("/sign-in/magic-link", {
      email: "known@example.com",
      callbackURL: "/settings",
    });

    expect(await answerOf(response)).toEqual({
      status: 200,
      body: { status: true },
    });
    expect(errorRecords("[AUTH] Sign-in link request failed")).toEqual([
      expect.objectContaining({
        level: "error",
        attributes: expect.objectContaining({
          to: "kn***@example.com",
          err: "SyntaxError",
        }),
      }),
    ]);
  });
});

describe("the landing page read of a damaged row", () => {
  it("finds nothing when the magic-link row's value is not JSON", async () => {
    await prisma.verification.create({
      data: {
        identifier: NOT_JSON_IDENTIFIER,
        value: "not-json",
        expiresAt: IN_FIFTEEN_MINUTES,
      },
    });

    expect(await magicLinkEmailForToken(NOT_JSON_TOKEN, NOW)).toBeNull();
  });
});
