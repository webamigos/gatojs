import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

const { received, failures, requestState, cookieJar, intlState } = vi.hoisted(
  () => ({
    received: [] as AnyDomainEvent[],
    failures: { bus: false, subscriber: false },
    requestState: { headers: new Headers() },
    cookieJar: new Map<string, string>(),
    intlState: {
      locale: "en" as "pl" | "en",
      failTranslations: false,
      translationCalls: 0,
    },
  }),
);

vi.mock("@/shared/lib/events/emit-event", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/shared/lib/events/emit-event")>();
  return {
    ...original,
    emitEvent: (...args: Parameters<typeof original.emitEvent>) =>
      failures.bus
        ? Promise.reject(new Error("bus down"))
        : original.emitEvent(...args),
  };
});
vi.mock("@/server-registry.generated", async () => {
  const run = (event: AnyDomainEvent) => {
    received.push(event);
    if (failures.subscriber) {
      throw new Error("probe subscriber failed");
    }
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "account.profile-updated": { id: "probe.profile-updated", run },
          "account.password-changed": { id: "probe.password-changed", run },
        },
      },
    ],
  };
});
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
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { changePasswordCommand } from "@/features/auth/services/commands/change-password-command";
import { auth } from "@/shared/lib/auth";
import { createPasswordResetUrl } from "@/shared/lib/auth/password-reset-url";
import { createWelcomeSetPasswordUrl } from "@/shared/lib/auth/welcome-set-password";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const ORIGIN = "http://localhost:3000";
const OLD_PASSWORD = "old-pass-1";
const NEW_PASSWORD = "new-pass-123";
const IMAGE = "https://cdn.example.com/a.png";

let world: {
  ann: { id: string };
  loner: { id: string };
  other: { id: string };
  superadmin: { id: string };
  annHeaders: Headers;
};

async function headersFor(
  userId: string,
  impersonatedBy: string | null = null,
): Promise<Headers> {
  const { id } = await createSession({ userId, activeOrganizationId: null });
  const { token } = await prisma.session.update({
    where: { id },
    data: { impersonatedBy },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: signed.split(";")[0] ?? "" });
}

async function post(
  path: string,
  body: unknown,
  headers: Headers = new Headers(),
): Promise<Response> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", ORIGIN);
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

async function nameOf(userId: string): Promise<string> {
  const { name } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true },
  });
  return name;
}

function tokenFromUrl(url: string): string {
  return /\/reset-password\/([^?]+)\?/.exec(url)?.[1] ?? "";
}

function profileUpdated(
  userId: string,
  fields: string[],
  impersonatedBy: string | null = null,
) {
  return {
    id: EMITTED_EVENT_ID,
    occurredAt: EMITTED_OCCURRED_AT,
    name: "account.profile-updated",
    scope: "user",
    organizationId: null,
    actorUserId: userId,
    serviceMode: false,
    impersonatedBy,
    payload: { userId, fields },
  };
}

function passwordChanged(
  userId: string,
  method: "change" | "reset",
  otherSessionsRevoked: boolean,
) {
  return {
    id: EMITTED_EVENT_ID,
    occurredAt: EMITTED_OCCURRED_AT,
    name: "account.password-changed",
    scope: "user",
    organizationId: null,
    actorUserId: userId,
    serviceMode: false,
    impersonatedBy: null,
    payload: { userId, method, otherSessionsRevoked },
  };
}

beforeEach(async () => {
  await resetDatabase();
  mailCapture.clear();
  cookieJar.clear();
  received.length = 0;
  failures.bus = false;
  failures.subscriber = false;
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const ann = await createUser({ email: "ann@a.example" });
  const loner = await createUser({ email: "loner@c.example" });
  const other = await createUser({ email: "other@b.example" });
  await prisma.user.update({ where: { id: ann.id }, data: { name: "Ann" } });
  await prisma.account.create({
    data: {
      userId: ann.id,
      accountId: ann.id,
      providerId: "credential",
      password: await hashPassword(OLD_PASSWORD),
    },
  });
  await createOrganization({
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
  world = {
    ann,
    loner,
    other,
    superadmin,
    annHeaders: await headersFor(ann.id),
  };
});

afterEach(() => {
  removeDevtoolsSink();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("account.profile-updated on real better-auth", () => {
  it("a rename by a user of two organizations emits one event outside any organization", async () => {
    await auth.api.updateUser({
      body: { name: "Anna" },
      headers: world.annHeaders,
    });

    expect(received).toEqual([profileUpdated(world.ann.id, ["name"])]);
    expect(Object.keys(received[0]?.payload as object).sort()).toEqual([
      "fields",
      "userId",
    ]);
  });

  it("a rename by a user without an organization emits the event", async () => {
    await auth.api.updateUser({
      body: { name: "Lone" },
      headers: await headersFor(world.loner.id),
    });

    expect(received).toEqual([profileUpdated(world.loner.id, ["name"])]);
  });

  it("a rename to the current name emits the event", async () => {
    await auth.api.updateUser({
      body: { name: "Ann" },
      headers: world.annHeaders,
    });

    expect(received).toEqual([profileUpdated(world.ann.id, ["name"])]);
  });

  it("writes from two sessions of one user emit one event each", async () => {
    const secondDevice = await headersFor(world.ann.id);

    await auth.api.updateUser({
      body: { name: "Bob" },
      headers: world.annHeaders,
    });
    await auth.api.updateUser({ body: { name: "Ann" }, headers: secondDevice });

    expect(received).toEqual([
      profileUpdated(world.ann.id, ["name"]),
      profileUpdated(world.ann.id, ["name"]),
    ]);
    expect(await nameOf(world.ann.id)).toBe("Ann");
  });

  it("a name and an image emit both field names sorted, without an unknown field", async () => {
    const result = await auth.api.updateUser({
      body: { name: "Ann", image: IMAGE, foo: "x" } as never,
      headers: world.annHeaders,
    });

    expect(result).toEqual({ status: true });
    expect(received).toEqual([profileUpdated(world.ann.id, ["image", "name"])]);
  });

  it("a rename while impersonating names the administrator", async () => {
    const result = await auth.api.updateUser({
      body: { name: "Anna" },
      headers: await headersFor(world.ann.id, world.superadmin.id),
    });

    expect(result).toEqual({ status: true });
    expect(received).toEqual([
      profileUpdated(world.ann.id, ["name"], world.superadmin.id),
    ]);
  });

  it("a refused name emits nothing", async () => {
    const error = await rejection(
      auth.api.updateUser({
        body: { name: "a".repeat(101) },
        headers: world.annHeaders,
      }),
    );

    expect(error).toMatchObject({ body: { code: "INVALID_NAME" } });
    expect(received).toEqual([]);
  });

  it("the dev console entry carries the field name and not the value", async () => {
    const entries: { kind: string; data: unknown }[] = [];
    installDevtoolsSink(
      { record: (kind, data) => entries.push({ kind, data }) },
      () => undefined,
    );

    await auth.api.updateUser({
      body: { name: "Anna" },
      headers: world.annHeaders,
    });

    const events = entries.filter(({ kind }) => kind === "event");
    expect(events).toHaveLength(1);
    expect(events[0]?.data).toMatchObject({
      name: "account.profile-updated",
      organizationId: null,
      payload: { userId: world.ann.id, fields: ["name"] },
      rejected: null,
    });
    expect(JSON.stringify(events)).not.toContain("Anna");
  });

  it.each(["bus", "subscriber"] as const)(
    "a failing %s leaves the rename in place",
    async (part) => {
      failures[part] = true;

      const result = await auth.api.updateUser({
        body: { name: "Anna" },
        headers: world.annHeaders,
      });

      expect(result).toEqual({ status: true });
      expect(await nameOf(world.ann.id)).toBe("Anna");
      expect(received).toHaveLength(part === "bus" ? 0 : 1);
    },
  );
});

describe("account.password-changed with method change", () => {
  it("changePasswordCommand emits one event with the other sessions revoked", async () => {
    requestState.headers = world.annHeaders;

    const result = await changePasswordCommand(OLD_PASSWORD, NEW_PASSWORD);

    expect(result).toEqual({ success: true });
    expect(received).toEqual([passwordChanged(world.ann.id, "change", true)]);
  });

  it.each([
    ["false", { revokeOtherSessions: false }],
    ["missing", {}],
  ])(
    "a direct call with revokeOtherSessions %s reports the other sessions as kept",
    async (_label, extra) => {
      await headersFor(world.ann.id);

      await auth.api.changePassword({
        body: {
          currentPassword: OLD_PASSWORD,
          newPassword: NEW_PASSWORD,
          ...extra,
        },
        headers: world.annHeaders,
      });

      expect(
        await prisma.session.count({ where: { userId: world.ann.id } }),
      ).toBe(2);
      expect(received).toEqual([
        passwordChanged(world.ann.id, "change", false),
      ]);
    },
  );

  it("a wrong current password emits nothing", async () => {
    requestState.headers = world.annHeaders;

    const result = await changePasswordCommand("not-the-one-0", NEW_PASSWORD);

    expect(result).toMatchObject({
      success: false,
      code: "auth.password-change-failed",
    });
    expect(received).toEqual([]);
  });

  it("a change refused while impersonating emits nothing", async () => {
    const response = await post(
      "/change-password",
      {
        currentPassword: OLD_PASSWORD,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      },
      await headersFor(world.ann.id, world.superadmin.id),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "IMPERSONATION_BLOCKED",
    });
    expect(received).toEqual([]);
  });
});

describe("account.password-changed with method reset", () => {
  it.each([
    ["the reset link", createPasswordResetUrl],
    ["the welcome set-password link", createWelcomeSetPasswordUrl],
  ])("a new password through %s emits one event", async (_label, createUrl) => {
    const token = tokenFromUrl(await createUrl(world.ann.id));

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token,
    });

    expect(response.status).toBe(200);
    expect(received).toEqual([passwordChanged(world.ann.id, "reset", true)]);
  });

  it("the first password of a user without one emits the reset event", async () => {
    const token = tokenFromUrl(
      await createWelcomeSetPasswordUrl(world.loner.id),
    );

    await post("/reset-password", { newPassword: NEW_PASSWORD, token });

    expect(received).toEqual([passwordChanged(world.loner.id, "reset", true)]);
  });

  it("an unknown token emits nothing", async () => {
    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token: "not-a-real-token-000000",
    });

    expect(response.status).toBe(400);
    expect(received).toEqual([]);
  });

  it("a spent token emits no second event", async () => {
    const token = tokenFromUrl(await createPasswordResetUrl(world.ann.id));
    await post("/reset-password", { newPassword: NEW_PASSWORD, token });

    const response = await post("/reset-password", {
      newPassword: "another-pass-22",
      token,
    });

    expect(response.status).toBe(400);
    expect(received).toEqual([passwordChanged(world.ann.id, "reset", true)]);
  });

  it("a failing bus leaves the reset in place", async () => {
    failures.bus = true;
    const token = tokenFromUrl(await createPasswordResetUrl(world.ann.id));

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token,
    });

    expect(response.status).toBe(200);
    failures.bus = false;
    const signIn = await post("/sign-in/email", {
      email: "ann@a.example",
      password: NEW_PASSWORD,
    });
    expect(signIn.status).toBe(200);
  });
});
