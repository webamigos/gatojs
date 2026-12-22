import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

const { received, requestState, cookieJar, intlState } = vi.hoisted(() => ({
  received: [] as AnyDomainEvent[],
  requestState: { headers: new Headers() },
  cookieJar: new Map<string, string>(),
  intlState: {
    locale: "en" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const value = cookieJar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set: (name: string, value: string) => {
      cookieJar.set(name, value);
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  })),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/server-registry.generated", async () => {
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [
      {
        module: "fixture",
        command: "account.update-name",
        hook: {
          id: "fixture.reserved-names",
          scope: "self",
          before: async (input: { name?: unknown }) => {
            if (input.name === "admin") {
              const { codedError } =
                await import("@/shared/lib/commands/command-errors");
              throw codedError("fixture.name-reserved");
            }
          },
        },
      },
    ],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "fixture",
        value: {
          "account.profile-updated": {
            id: "fixture.profile-updated",
            run: (event: AnyDomainEvent) => {
              received.push(event);
            },
          },
        },
      },
    ],
  };
});
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  return {
    modules: [
      ...original.modules,
      { key: "fixture", nav: [], routePrefixes: [] },
    ],
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { updateAccountNameCommand } from "../update-account-name-command";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const ORIGIN = "http://localhost:3000";

let world: {
  ann: { id: string };
  loner: { id: string };
  other: { id: string };
  superadmin: { id: string };
  orgA: { id: string };
};

async function cookieFor(
  userId: string,
  options: {
    organizationId?: string | null;
    impersonatedBy?: string | null;
  } = {},
): Promise<string> {
  const { id } = await createSession({
    userId,
    activeOrganizationId: options.organizationId ?? null,
  });
  const { token } = await prisma.session.update({
    where: { id },
    data: { impersonatedBy: options.impersonatedBy ?? null },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

async function getSessionOverHttp(cookie: string): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/get-session`, { headers: { cookie } }),
  );
}

async function nameOf(userId: string): Promise<string> {
  const { name } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true },
  });
  return name;
}

function profileUpdated(userId: string, impersonatedBy: string | null) {
  return {
    id: EMITTED_EVENT_ID,
    occurredAt: EMITTED_OCCURRED_AT,
    name: "account.profile-updated",
    scope: "user",
    organizationId: null,
    actorUserId: userId,
    serviceMode: false,
    impersonatedBy,
    payload: { userId, fields: ["name"] },
  };
}

function expectNoTrace(): void {
  expect(received).toEqual([]);
  expect(cookieJar.size).toBe(0);
}

beforeEach(async () => {
  await resetDatabase();
  received.length = 0;
  cookieJar.clear();
  requestState.headers = new Headers();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const ann = await createUser({ email: "ann@a.example" });
  const loner = await createUser({ email: "loner@c.example" });
  const other = await createUser({ email: "other@b.example" });
  await prisma.user.update({ where: { id: ann.id }, data: { name: "Ann" } });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: ann.id, role: "member" }],
  });
  await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: ann.id, role: "member" },
      { userId: other.id, role: "owner" },
    ],
  });
  world = { ann, loner, other, superadmin, orgA };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("updateAccountNameCommand on real better-auth", () => {
  it("renames the caller with one event that never carries the name", async () => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id, {
        organizationId: world.orgA.id,
      }),
    });

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual({ success: true, data: { name: "Anna" } });
    expect(await nameOf(world.ann.id)).toBe("Anna");
    expect(await nameOf(world.other.id)).toBe("other");
    expect(received).toEqual([profileUpdated(world.ann.id, null)]);
    expect(JSON.stringify(received)).not.toContain("Anna");
  });

  it("forwards a session cookie that already serves the new name", async () => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id),
    });

    await updateAccountNameCommand({ name: "Anna" });

    expect([...cookieJar.keys()].sort()).toEqual([
      "better-auth.session_data",
      "better-auth.session_token",
    ]);
    const forwarded = [...cookieJar]
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
      .join("; ");
    const session = await getSessionOverHttp(forwarded);
    expect(await session.json()).toMatchObject({ user: { name: "Anna" } });
  });

  it.each(["Ann", "  Ann  "])(
    "submitting the current name as %j succeeds without an event or a cookie",
    async (name) => {
      requestState.headers = new Headers({
        cookie: await cookieFor(world.ann.id),
      });

      const result = await updateAccountNameCommand({ name });

      expect(result).toEqual({ success: true, data: { name: "Ann" } });
      expect(await nameOf(world.ann.id)).toBe("Ann");
      expectNoTrace();
    },
  );

  it("a stored name with surrounding spaces is a change to the trimmed name", async () => {
    await prisma.$executeRaw`UPDATE "users" SET "name" = '  Ann  ' WHERE "id" = ${world.ann.id}::uuid`;
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id),
    });

    const result = await updateAccountNameCommand({ name: "Ann" });

    expect(result).toEqual({ success: true, data: { name: "Ann" } });
    expect(await nameOf(world.ann.id)).toBe("Ann");
    expect(received).toEqual([profileUpdated(world.ann.id, null)]);
  });

  it("the same change sent twice is one event", async () => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id),
    });

    await updateAccountNameCommand({ name: "Anna" });
    const second = await updateAccountNameCommand({ name: "Anna" });

    expect(second).toEqual({ success: true, data: { name: "Anna" } });
    expect(received).toHaveLength(1);
  });

  it.each([
    ["an empty name", ""],
    [
      "a 101-character name",
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    ],
  ])("%s is refused with account.name-invalid", async (_label, name) => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id),
    });

    const result = await updateAccountNameCommand({ name });

    expect(result).toEqual({
      success: false,
      code: "account.name-invalid",
      error: "Enter your full name (1 to 100 characters).",
    });
    expect(await nameOf(world.ann.id)).toBe("Ann");
    expectNoTrace();
  });

  it("no session is refused with core.session-expired", async () => {
    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual({
      success: false,
      code: "core.session-expired",
      error: "Your session has expired. Sign in again.",
    });
    expectNoTrace();
  });

  it("a revoked session with a warm cookie cache cannot rename", async () => {
    const tokenCookie = await cookieFor(world.ann.id);
    const warm = await getSessionOverHttp(tokenCookie);
    const dataCookie = warm.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0] ?? "")
      .find((entry) => entry.startsWith("better-auth.session_data="));
    expect(dataCookie).toBeDefined();
    await prisma.session.deleteMany({ where: { userId: world.ann.id } });
    requestState.headers = new Headers({
      cookie: `${tokenCookie}; ${dataCookie}`,
    });

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toMatchObject({
      success: false,
      code: "core.session-expired",
    });
    expect(await nameOf(world.ann.id)).toBe("Ann");
    expectNoTrace();
  });

  it("while impersonating is allowed, and the event names the administrator", async () => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id, {
        organizationId: world.orgA.id,
        impersonatedBy: world.superadmin.id,
      }),
    });

    const result = await updateAccountNameCommand({ name: "Anna" });

    expect(result).toEqual({ success: true, data: { name: "Anna" } });
    expect(await nameOf(world.ann.id)).toBe("Anna");
    expect(await nameOf(world.superadmin.id)).toBe("serwis");
    expect(received).toEqual([
      profileUpdated(world.ann.id, world.superadmin.id),
    ]);
  });

  it.each(["loner", "superadmin"] as const)(
    "a %s without an active organization needs no organization and no confirmation",
    async (who) => {
      requestState.headers = new Headers({
        cookie: await cookieFor(world[who].id),
      });

      const result = await updateAccountNameCommand({ name: "Lone" });

      expect(result).toEqual({ success: true, data: { name: "Lone" } });
      expect(await nameOf(world[who].id)).toBe("Lone");
      expect(received).toEqual([profileUpdated(world[who].id, null)]);
    },
  );

  it("a module's self hook refuses a reserved name with its code, and nothing changes", async () => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id),
    });

    const result = await updateAccountNameCommand({ name: "admin" });

    expect(result).toMatchObject({
      success: false,
      code: "fixture.name-reserved",
    });
    expect(await nameOf(world.ann.id)).toBe("Ann");
    expectNoTrace();
  });

  it("a name better-auth's profile rules refuse never reaches the row", async () => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id),
    });

    const result = await updateAccountNameCommand({ name: "An\u0000na" });

    expect(result).toMatchObject({
      success: false,
      code: "account.name-invalid",
    });
    expect(await nameOf(world.ann.id)).toBe("Ann");
    expectNoTrace();
  });

  it("a failing better-auth write is account.name-save-failed, and nothing changes", async () => {
    requestState.headers = new Headers({
      cookie: await cookieFor(world.ann.id),
    });
    const failing = vi
      .spyOn(auth.api, "updateUser")
      .mockRejectedValue(new Error("db down"));

    const result = await updateAccountNameCommand({ name: "Anna" });
    failing.mockRestore();

    expect(result).toEqual({
      success: false,
      code: "account.name-save-failed",
      error: "Could not save your name.",
    });
    expect(await nameOf(world.ann.id)).toBe("Ann");
    expectNoTrace();
  });
});
