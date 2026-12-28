import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { stubProfile } = vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
  return {
    stubProfile: {
      id: "stub-account-1",
      email: "piotr@example.com",
      name: "Piotr Sowa",
      emailVerified: true,
    },
  };
});

vi.mock("@/gato.config", () => ({
  default: {
    auth: { magicLink: true },
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("@/server-registry.generated", async () => {
  const { stubSocialProvider } =
    await import("@/test/integration/stub-social-provider");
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
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [stubSocialProvider({ id: "stub", profile: stubProfile })],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mail = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";
import {
  ANNA,
  ANNA_ID,
  MAREK,
  MAREK_BLOCKED,
  MAREK_ID,
  MAREK_WITH_HASH,
  peopleFile,
  PIOTR_BLOCKED,
  PIOTR_ID,
  seedPeopleWorld,
} from "./admin-import-users.fixture";

const ORIGIN = "http://localhost:3000";
const OLD_PASSWORD = "Correct-Horse-1";
const NEW_PASSWORD = "Brand-New-Password-2";
const RESET_TOKEN = "fixture-reset-token-1234";
const LINK_TOKEN = "fixture-token-banned";
const LINK_IDENTIFIER =
  "magic-link:nMmDHDeW0g3uwrhSwuRzdktUD--Jozo-9sV7CeGh2uQ";

async function importUsers(...users: unknown[]) {
  const { importPeople } = await import("../lib/admin-import-users");
  return importPeople({
    content: peopleFile(...users),
    organizationSlug: "acme",
    actorEmail: "admin@example.com",
    allowOwners: true,
    addMemberships: false,
    dryRun: false,
  });
}

function post(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify(body),
    }),
  );
}

async function passwordStatus(
  email: string,
  password: string,
): Promise<number> {
  const response = await post("/sign-in/email", { email, password });
  return response.status;
}

async function choosePasswordWithResetLink(userId: string): Promise<number> {
  await prisma.verification.create({
    data: {
      identifier: `reset-password:${RESET_TOKEN}`,
      value: userId,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
  const response = await post("/reset-password", {
    token: RESET_TOKEN,
    newPassword: NEW_PASSWORD,
  });
  return response.status;
}

async function openMagicLink(email: string): Promise<Response> {
  await prisma.verification.create({
    data: {
      identifier: LINK_IDENTIFIER,
      value: JSON.stringify({ type: "magic-link", email, name: "" }),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    },
  });
  return auth.handler(
    new Request(
      `${ORIGIN}/api/auth/magic-link/verify?token=${LINK_TOKEN}&callbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in`,
    ),
  );
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

beforeEach(async () => {
  await resetDatabase();
  mail.clear();
  await seedPeopleWorld();
});

afterAll(async () => {
  mail.restore();
  await prisma.$disconnect();
});

describe("the ways into the app that these tests use, for a person who was not imported", () => {
  beforeEach(async () => {
    await auth.api.createUser({
      body: {
        email: "piotr@example.com",
        name: "Piotr Sowa",
        role: "user",
        data: { id: PIOTR_ID, emailVerified: true },
      },
    });
  });

  it("the reset link and then the new password open a session", async () => {
    expect(await choosePasswordWithResetLink(PIOTR_ID)).toBe(200);
    expect(await passwordStatus("piotr@example.com", NEW_PASSWORD)).toBe(200);
    expect(await sessionsOf(PIOTR_ID)).toBe(1);
  });

  it("the magic link opens a session", async () => {
    await openMagicLink("piotr@example.com");

    expect(await sessionsOf(PIOTR_ID)).toBe(1);
  });

  it("the social account opens a session", async () => {
    await signInThroughStub(auth.handler, { provider: "stub" });

    expect(await sessionsOf(PIOTR_ID)).toBe(1);
  });

  it("sign-up is open for an email that nobody has", async () => {
    const response = await post("/sign-up/email", {
      email: "new@example.com",
      name: "New Person",
      password: NEW_PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(
      await prisma.user.count({ where: { email: "new@example.com" } }),
    ).toBe(1);
  });
});

describe("an imported person with the hash of the old app", () => {
  it("signs in with the old password, and keeps the creation date", async () => {
    await importUsers(ANNA);

    expect(await passwordStatus("anna@example.com", OLD_PASSWORD)).toBe(200);
    expect(await sessionsOf(ANNA_ID)).toBe(1);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: ANNA_ID },
        select: { createdAt: true },
      }),
    ).toEqual({ createdAt: new Date("2024-03-01T08:00:00.000Z") });
  });

  it("cannot sign in with a wrong password", async () => {
    await importUsers(ANNA);

    expect(await passwordStatus("anna@example.com", "Correct-Horse-2")).toBe(
      401,
    );
    expect(await sessionsOf(ANNA_ID)).toBe(0);
  });

  it("keeps the password chosen in the app when the same file is imported again", async () => {
    await importUsers(ANNA);
    expect(await choosePasswordWithResetLink(ANNA_ID)).toBe(200);

    await importUsers(ANNA);

    expect(await passwordStatus("anna@example.com", NEW_PASSWORD)).toBe(200);
    expect(await passwordStatus("anna@example.com", OLD_PASSWORD)).toBe(401);
  });
});

describe("an imported person without a hash", () => {
  it("cannot sign in with a password until a new one is chosen with Forgot password", async () => {
    await importUsers(MAREK);
    expect(await passwordStatus("marek@example.com", OLD_PASSWORD)).toBe(401);

    const asked = await post("/request-password-reset", {
      email: "marek@example.com",
      redirectTo: `${ORIGIN}/reset-password`,
    });
    expect(asked.status).toBe(200);
    await vi.waitFor(() =>
      expect(mail.sent.map(({ to }) => to)).toEqual(["marek@example.com"]),
    );
    const { identifier } = await prisma.verification.findFirstOrThrow({
      where: { identifier: { startsWith: "reset-password:" }, value: MAREK_ID },
      select: { identifier: true },
    });
    const changed = await post("/reset-password", {
      token: identifier.slice("reset-password:".length),
      newPassword: NEW_PASSWORD,
    });

    expect(changed.status).toBe(200);
    expect(await passwordStatus("marek@example.com", NEW_PASSWORD)).toBe(200);
    expect(await sessionsOf(MAREK_ID)).toBe(1);
  });
});

describe("a person imported as blocked", () => {
  beforeEach(async () => {
    await importUsers(PIOTR_BLOCKED);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: PIOTR_ID },
        select: { banned: true, banExpires: true },
      }),
    ).toEqual({ banned: true, banExpires: null });
  });

  it("cannot sign in with the password of the old app", async () => {
    expect(await passwordStatus("piotr@example.com", OLD_PASSWORD)).toBe(401);
    expect(await sessionsOf(PIOTR_ID)).toBe(0);
  });

  it("cannot sign in after a reset of the password", async () => {
    await choosePasswordWithResetLink(PIOTR_ID);

    expect(await passwordStatus("piotr@example.com", NEW_PASSWORD)).not.toBe(
      200,
    );
    expect(await sessionsOf(PIOTR_ID)).toBe(0);
  });

  it("cannot sign in with a magic link", async () => {
    await openMagicLink("piotr@example.com");

    expect(await sessionsOf(PIOTR_ID)).toBe(0);
  });

  it("cannot sign in with a social account of the same email", async () => {
    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback).not.toBeNull();
    expect(await prisma.session.count()).toBe(0);
    expect(
      await prisma.user.count({ where: { email: "piotr@example.com" } }),
    ).toBe(1);
  });

  it.each(["piotr@example.com", "Piotr@Example.com"])(
    "keeps the email, so sign-up with %s creates no account and no session",
    async (email) => {
      await post("/sign-up/email", {
        email,
        name: "Somebody Else",
        password: NEW_PASSWORD,
      });

      expect(
        await prisma.user.findMany({
          where: { email: { equals: email, mode: "insensitive" } },
          select: { id: true, name: true, banned: true },
        }),
      ).toEqual([{ id: PIOTR_ID, name: "Piotr Sowa", banned: true }]);
      expect(await prisma.account.count()).toBe(0);
      expect(await prisma.session.count()).toBe(0);
    },
  );
});

describe("a person who was active and is blocked by a later file", () => {
  it("cannot sign in any more, also after a file that calls the person active", async () => {
    await importUsers(MAREK_WITH_HASH);
    expect(await passwordStatus("marek@example.com", OLD_PASSWORD)).toBe(200);

    await importUsers(MAREK_BLOCKED);

    expect(await sessionsOf(MAREK_ID)).toBe(0);
    expect(await passwordStatus("marek@example.com", OLD_PASSWORD)).toBe(403);
    await importUsers(MAREK_WITH_HASH);
    expect(await passwordStatus("marek@example.com", OLD_PASSWORD)).toBe(403);
    expect(await sessionsOf(MAREK_ID)).toBe(0);
  });
});
