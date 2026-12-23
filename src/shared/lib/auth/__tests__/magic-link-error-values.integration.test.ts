import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { envOverrides, issued } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
  issued: [] as string[],
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

vi.mock("@/server-registry.generated", async () => {
  const realEnv = (await import("@gatojs/env")).createEnv([]);
  const { magicLink } = await import("better-auth/plugins");
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    gatoConfig: {},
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
    authPlugins: [
      magicLink({
        storeToken: "hashed",
        sendMagicLink: async ({ token }) => {
          issued.push(token);
        },
      }),
    ],
    auditSinks: [],
    moduleSubscribers: [],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-20T10:00:00.000Z");
const IN_FIFTEEN_MINUTES = new Date("2026-12-20T10:15:00.000Z");
const AN_HOUR_AGO = new Date("2026-12-20T09:00:00.000Z");

const EXPIRED_TOKEN = "fixture-token-expired";
const EXPIRED_IDENTIFIER =
  "magic-link:ug7JNfIUj8Bpy1-ML_Dn8R80xQv1Z4UWsMDpwa1OLSs";
const BANNED_TOKEN = "fixture-token-banned";
const BANNED_IDENTIFIER =
  "magic-link:nMmDHDeW0g3uwrhSwuRzdktUD--Jozo-9sV7CeGh2uQ";
const GATE_TOKEN = "fixture-token-gate";
const GATE_IDENTIFIER =
  "magic-link:GukG9NrpEnXAamz-Vp8SUIpu7T6o_1Eamw7LxxJY4yE";

function requestLink(email: string): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/magic-link`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        cookie: "NEXT_LOCALE=en",
      },
      body: JSON.stringify({ email, name: "known", callbackURL: "/settings" }),
    }),
  );
}

function verify(token: string): Promise<Response> {
  const query = `token=${token}&callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link`;
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/magic-link/verify?${query}`, {
      method: "GET",
      headers: { cookie: "NEXT_LOCALE=en" },
    }),
  );
}

async function insertTokenRow(input: {
  identifier: string;
  email: string;
  name: string;
  expiresAt: Date;
}): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier: input.identifier,
      value: JSON.stringify({
        type: "magic-link",
        email: input.email,
        name: input.name,
      }),
      expiresAt: input.expiresAt,
    },
  });
}

async function answer(response: Response) {
  return {
    status: response.status,
    location: response.headers.get("location"),
    body: await response.text(),
  };
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  envOverrides.AUTH_PUBLIC_SIGNUP = false;
  envOverrides.MULTI_ORG = false;
  issued.length = 0;
  mailCapture.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com", role: "admin" });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("what better-auth 1.7.31 answers on /magic-link/verify", () => {
  it("records the installed better-auth version these values belong to", async () => {
    const { readFile } = await import("node:fs/promises");
    const manifest = JSON.parse(
      await readFile("node_modules/better-auth/package.json", "utf8"),
    ) as { version: string };

    expect(manifest.version).toBe("1.7.31");
  });

  it("a reused token redirects to the error callback with INVALID_TOKEN", async () => {
    await createUser({ email: "known@example.com" });
    await requestLink("known@example.com");
    const token = issued[0] ?? "";
    await verify(token);

    expect(await answer(await verify(token))).toEqual({
      status: 302,
      location:
        "http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN",
      body: "",
    });
  });

  it("an expired token redirects to the error callback with INVALID_TOKEN", async () => {
    await createUser({ email: "known@example.com" });
    await insertTokenRow({
      identifier: EXPIRED_IDENTIFIER,
      email: "known@example.com",
      name: "known",
      expiresAt: AN_HOUR_AGO,
    });

    expect(await answer(await verify(EXPIRED_TOKEN))).toEqual({
      status: 302,
      location:
        "http://localhost:3000/en/sign-in?method=magic-link&error=INVALID_TOKEN",
      body: "",
    });
  });

  it("a verify for a banned user is a 403 JSON BANNED_USER, not a redirect", async () => {
    await prisma.user.create({
      data: {
        email: "banned@example.com",
        name: "banned",
        emailVerified: true,
        banned: true,
        banExpires: null,
      },
    });
    await insertTokenRow({
      identifier: BANNED_IDENTIFIER,
      email: "banned@example.com",
      name: "banned",
      expiresAt: IN_FIFTEEN_MINUTES,
    });

    expect(await answer(await verify(BANNED_TOKEN))).toEqual({
      status: 403,
      location: null,
      body: '{"message":"This account is suspended. Contact the administrator.","code":"BANNED_USER"}',
    });
  });

  it("a verify refused by the sign-up gate redirects with SIGNUP_DISABLED and its description", async () => {
    await insertTokenRow({
      identifier: GATE_IDENTIFIER,
      email: "stranger@example.com",
      name: "stranger",
      expiresAt: IN_FIFTEEN_MINUTES,
    });

    expect(await answer(await verify(GATE_TOKEN))).toEqual({
      status: 302,
      location:
        "http://localhost:3000/en/sign-in?method=magic-link&error=SIGNUP_DISABLED&error_description=Sign-up+is+disabled",
      body: "",
    });
  });
});
