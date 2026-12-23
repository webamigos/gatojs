import { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { envOverrides, currentHeaders } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  currentHeaders: { value: new Headers() },
}));

vi.mock("@/gato.config", () => ({
  default: {
    auth: { emailVerification: "required" },
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => currentHeaders.value),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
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
    gatoConfig: { auth: { emailVerification: "required" } },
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

import { serializeSignedCookie } from "better-call";
import "@/shared/lib/audit";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { inviteUserCommand } from "@/features/users/services/commands/invite-user-command";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "ada-password-123";
const SIGNED_UP_AT = new Date("2026-12-19T10:00:00.000Z");
const REDIS_URL = process.env.INTEGRATION_REDIS_URL ?? "redis://localhost:6390";
const RATE_LIMIT_KEYS = "gato:rate-limit:*send-verification-email*";

function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .filter((entry) => entry !== "")
    .join("; ");
}

function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  );
}

function signUp(
  email: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return post(
    "/sign-up/email",
    { name: "Ada", email, password: PASSWORD },
    headers,
  );
}

function signIn(email: string): Promise<Response> {
  return post("/sign-in/email", { email, password: PASSWORD });
}

function verificationMailsTo(email: string) {
  return mailCapture.sent.filter(
    (entry) =>
      entry.to === email && entry.templateId === "auth.email-verification",
  );
}

function verificationLinkIn(text: string): string {
  const match = /https?:\/\/\S*verify-email\?token=[^\s"<>)]+/.exec(text);
  if (match === null) {
    throw new Error(`no verification link in: ${text}`);
  }
  return match[0];
}

function lastVerificationLinkTo(email: string): string {
  const mails = verificationMailsTo(email);
  const last = mails[mails.length - 1];
  return verificationLinkIn(last?.text ?? "");
}

function openLink(link: string): Promise<Response> {
  const url = new URL(link);
  return auth.handler(
    new Request(`${ORIGIN}${url.pathname}${url.search}`, { method: "GET" }),
  );
}

function landing(response: Response): URL {
  return new URL(response.headers.get("location") ?? "", ORIGIN);
}

async function storedUser(email: string) {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerified: true },
  });
}

async function sessionsOf(email: string): Promise<number> {
  return prisma.session.count({ where: { user: { email } } });
}

const world = { ownerId: "", orgA: "" };

async function actAsOwner(): Promise<void> {
  const session = await createSession({
    userId: world.ownerId,
    activeOrganizationId: world.orgA,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = true;
  envOverrides.MULTI_ORG = false;
  mailCapture.clear();
  currentHeaders.value = new Headers();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  world.ownerId = owner.id;
  world.orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  }).then((organization) => organization.id);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("sign-up with required email verification", () => {
  it("answers 200 and sends one en verification mail with a link", async () => {
    const response = await signUp("ada@example.com", {
      cookie: "NEXT_LOCALE=en",
    });

    expect(response.status).toBe(200);
    const mails = verificationMailsTo("ada@example.com");
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      subject: "Confirm your email address",
      locale: "en",
      sensitive: true,
      delivery: "direct",
    });
    expect(verificationLinkIn(mails[0]?.text ?? "")).toContain(
      "verify-email?token=",
    );
  });

  it("sends the verification mail in Polish without a locale", async () => {
    await signUp("ada@example.com");

    const mails = verificationMailsTo("ada@example.com");
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toBe("Potwierdź adres e-mail");
    expect(mails[0]?.locale).toBe("pl");
  });

  it("creates the user unverified and without a session", async () => {
    await signUp("ada@example.com");

    expect((await storedUser("ada@example.com"))?.emailVerified).toBe(false);
    expect(await sessionsOf("ada@example.com")).toBe(0);
  });

  it("refuses sign-in before verifying with 403 EMAIL_NOT_VERIFIED, creates no session and mails a new link", async () => {
    await signUp("ada@example.com");

    const response = await signIn("ada@example.com");

    expect(response.status).toBe(403);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "EMAIL_NOT_VERIFIED",
    );
    expect(await sessionsOf("ada@example.com")).toBe(0);
    expect(cookiesFrom(response)).not.toContain("session_token");
    expect(verificationMailsTo("ada@example.com")).toHaveLength(2);
  });

  it("opening the link verifies the address and lands on /sign-in?verified=1 without a session", async () => {
    await signUp("ada@example.com");

    const opened = await openLink(lastVerificationLinkTo("ada@example.com"));

    expect(opened.status).toBe(302);
    const location = landing(opened);
    expect(location.pathname).toBe("/sign-in");
    expect(location.searchParams.get("verified")).toBe("1");
    expect(location.searchParams.get("error")).toBeNull();
    expect((await storedUser("ada@example.com"))?.emailVerified).toBe(true);
    expect(await sessionsOf("ada@example.com")).toBe(0);
  });

  it("signs in after the address was verified", async () => {
    await signUp("ada@example.com");
    await openLink(lastVerificationLinkTo("ada@example.com"));

    const response = await signIn("ada@example.com");

    expect(response.status).toBe(200);
    expect(await sessionsOf("ada@example.com")).toBe(1);
  });

  it("the link mailed on a refused sign-in also verifies the address", async () => {
    await signUp("ada@example.com");
    await signIn("ada@example.com");

    const opened = await openLink(lastVerificationLinkTo("ada@example.com"));

    expect(landing(opened).searchParams.get("error")).toBeNull();
    expect((await storedUser("ada@example.com"))?.emailVerified).toBe(true);
  });

  it("a tampered link does not verify and lands with INVALID_TOKEN", async () => {
    await signUp("ada@example.com");
    const link = lastVerificationLinkTo("ada@example.com");
    const tampered = link.replace("token=", "token=x");

    const opened = await openLink(tampered);

    expect(landing(opened).pathname).toBe("/sign-in");
    expect(landing(opened).searchParams.get("error")).toBe("INVALID_TOKEN");
    expect((await storedUser("ada@example.com"))?.emailVerified).toBe(false);
  });
});

describe("the verification link lifetime", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(SIGNED_UP_AT);
  });

  it("is still accepted 2 hours after sign-up", async () => {
    await signUp("ada@example.com");
    vi.setSystemTime(new Date("2026-12-19T12:00:00.000Z"));

    const opened = await openLink(lastVerificationLinkTo("ada@example.com"));

    expect(landing(opened).searchParams.get("error")).toBeNull();
    expect((await storedUser("ada@example.com"))?.emailVerified).toBe(true);
  });

  it("is still accepted 23 hours 59 minutes after sign-up", async () => {
    await signUp("ada@example.com");
    vi.setSystemTime(new Date("2026-12-20T09:59:00.000Z"));

    const opened = await openLink(lastVerificationLinkTo("ada@example.com"));

    expect(landing(opened).searchParams.get("error")).toBeNull();
    expect((await storedUser("ada@example.com"))?.emailVerified).toBe(true);
  });

  it("is refused 24 hours and 1 second after sign-up with TOKEN_EXPIRED and leaves the address unverified", async () => {
    await signUp("ada@example.com");
    vi.setSystemTime(new Date("2026-12-20T10:00:01.000Z"));

    const opened = await openLink(lastVerificationLinkTo("ada@example.com"));

    expect(opened.status).toBe(302);
    expect(landing(opened).pathname).toBe("/sign-in");
    expect(landing(opened).searchParams.get("error")).toBe("TOKEN_EXPIRED");
    expect((await storedUser("ada@example.com"))?.emailVerified).toBe(false);
  });
});

describe("send the link again", () => {
  async function resend(email: string, ip = "192.0.2.10"): Promise<Response> {
    return post(
      "/send-verification-email",
      { email, callbackURL: "/sign-in?verified=1" },
      { "x-forwarded-for": ip },
    );
  }

  async function answerOf(response: Response) {
    return { status: response.status, body: await response.json() };
  }

  it("answers the same for an unknown, a verified and an unverified address", async () => {
    await createUser({ email: "verified@example.com" });
    await signUp("ada@example.com");
    mailCapture.clear();

    const unknown = await answerOf(await resend("nobody@example.com"));
    const verified = await answerOf(await resend("verified@example.com"));
    const unverified = await answerOf(await resend("ada@example.com"));

    expect(unknown).toEqual({ status: 200, body: { status: true } });
    expect(verified).toEqual({ status: 200, body: { status: true } });
    expect(unverified).toEqual({ status: 200, body: { status: true } });
  });

  it("mails only the unverified address", async () => {
    await createUser({ email: "verified@example.com" });
    await signUp("ada@example.com");
    mailCapture.clear();

    await resend("nobody@example.com");
    await resend("verified@example.com");
    await resend("ada@example.com");

    expect(mailCapture.sent.map((entry) => entry.to)).toEqual([
      "ada@example.com",
    ]);
    expect(verificationMailsTo("ada@example.com")).toHaveLength(1);
  });

  describe("with the rate limiter on", () => {
    let redis: Redis | undefined;

    async function cleanKeys() {
      const keys = (await redis?.keys(RATE_LIMIT_KEYS)) ?? [];
      if (keys.length > 0) {
        await redis?.del(...keys);
      }
    }

    beforeEach(async () => {
      redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
      await cleanKeys();
      (await auth.$context).rateLimit.enabled = true;
    });

    afterEach(async () => {
      (await auth.$context).rateLimit.enabled = false;
      await cleanKeys();
      await redis?.quit();
    });

    it("answers 429 to the fourth resend inside 60 seconds from one IP", async () => {
      const statuses = [];
      for (const email of [
        "a@example.com",
        "b@example.com",
        "c@example.com",
        "d@example.com",
      ]) {
        statuses.push((await resend(email, "192.0.2.77")).status);
      }

      expect(statuses).toEqual([200, 200, 200, 429]);
    });

    it("keeps counting another IP separately", async () => {
      for (const email of ["a@example.com", "b@example.com", "c@example.com"]) {
        await resend(email, "192.0.2.78");
      }

      expect((await resend("d@example.com", "192.0.2.79")).status).toBe(200);
    });
  });
});

describe("the residual multi-org case with required verification", () => {
  beforeEach(() => {
    envOverrides.MULTI_ORG = true;
  });

  it("an attacker who signs up with the victim's address cannot sign in, so cannot invite a second member", async () => {
    const signedUp = await post("/sign-up/email", {
      name: "Mallory",
      email: "victim@example.com",
      password: "attacker-password-1",
    });
    expect(signedUp.status).toBe(200);

    const signedIn = await post("/sign-in/email", {
      email: "victim@example.com",
      password: "attacker-password-1",
    });

    expect(signedIn.status).toBe(403);
    expect(((await signedIn.json()) as { code?: string }).code).toBe(
      "EMAIL_NOT_VERIFIED",
    );
    expect(await sessionsOf("victim@example.com")).toBe(0);
    const invite = await post(
      "/organization/invite-member",
      { email: "helper@example.com", role: "member" },
      { cookie: cookiesFrom(signedIn) },
    );
    expect(invite.status).toBe(401);
    expect(await prisma.invitation.count()).toBe(0);
    const attackerOrganizations = await prisma.member.findMany({
      where: { user: { email: "victim@example.com" } },
      select: { organizationId: true },
    });
    expect(
      await prisma.member.count({
        where: {
          organizationId: {
            in: attackerOrganizations.map(
              ({ organizationId }) => organizationId,
            ),
          },
          user: { email: { not: "victim@example.com" } },
        },
      }),
    ).toBe(0);
  });
});

describe("an admin invitation with required email verification", () => {
  it("mails the invitee the invitation and no verification mail", async () => {
    await actAsOwner();
    mailCapture.clear();

    const result = await inviteUserCommand({
      name: "Invitee",
      email: "invitee@example.com",
      role: "member",
    });

    expect(result.success).toBe(true);
    expect((await storedUser("invitee@example.com"))?.emailVerified).toBe(true);
    expect(
      mailCapture.sent
        .filter((entry) => entry.to === "invitee@example.com")
        .map((entry) => entry.templateId),
    ).toEqual(["users.welcome"]);
    expect(verificationMailsTo("invitee@example.com")).toEqual([]);
  });
});
