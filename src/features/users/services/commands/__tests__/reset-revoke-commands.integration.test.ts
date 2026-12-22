import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, domainEvents } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  domainEvents: [] as unknown[],
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  const record = (event: unknown) => {
    domainEvents.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    ...(await import("@/test/message-registry")).messageRegistry(),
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
          "users.password-reset-sent": { id: "probe.reset-sent", run: record },
          "users.sessions-revoked": { id: "probe.revoked", run: record },
        },
      },
    ],
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
import { captureMail } from "@/shared/lib/mail/testing";

let mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { auth } from "@/shared/lib/auth";
import { revokeUserSessionsCommand } from "../revoke-user-sessions-command";
import { sendPasswordResetCommand } from "../send-password-reset-command";
import { FAILURES, SERVICE_MODE_RESULT } from "./account-command-fixtures";
import { translationState } from "./users-translations-double";
import { testId } from "@/test/ids";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

type Ids = { id: string };

let world: {
  admin: Ids;
  superadmin: Ids;
  ownerB: Ids;
  target: Ids;
  otherAdmin: Ids;
  bystander: Ids;
  orgA: Ids;
  orgB: Ids;
  adminHeaders: Headers;
  superadminHeaders: Headers;
  ownerBHeaders: Headers;
};

async function headersFor(
  userId: string,
  activeOrganizationId: string,
): Promise<Headers> {
  const session = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function as<T>(headers: Headers, work: () => Promise<T>): Promise<T> {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(headers, work);
}

function confirmationFor(organizationId: string) {
  return { serviceModeConfirmed: true, organizationId };
}

async function sessionCount(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

async function resetRowsFor(userId: string) {
  return prisma.verification.findMany({
    where: { value: userId, identifier: { startsWith: "reset-password:" } },
  });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  domainEvents.length = 0;
  mailCapture.restore();
  mailCapture = captureMail();
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const ownerB = await createUser({ email: "owner@b.example" });
  const target = await createUser({ email: "target@b.example" });
  const otherAdmin = await createUser({
    email: "admin2@a.example",
    role: "admin",
  });
  const bystander = await createUser({ email: "bystander@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: otherAdmin.id, role: "admin" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: ownerB.id, role: "owner" },
      { userId: target.id, role: "member" },
      { userId: bystander.id, role: "member" },
    ],
  });
  world = {
    admin,
    superadmin,
    ownerB,
    target,
    otherAdmin,
    bystander,
    orgA,
    orgB,
    adminHeaders: await headersFor(admin.id, orgA.id),
    superadminHeaders: await headersFor(superadmin.id, orgA.id),
    ownerBHeaders: await headersFor(ownerB.id, orgB.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("users.revoke-sessions on real Postgres", () => {
  it("deletes only the target's sessions, across organizations, and emits one event with the admin's origin", async () => {
    await headersFor(world.target.id, world.orgB.id);
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgA.id,
    });
    const bystanderSessions = await sessionCount(world.bystander.id);
    await headersFor(world.bystander.id, world.orgB.id);
    const adminSessions = await sessionCount(world.admin.id);
    expect(await sessionCount(world.target.id)).toBe(2);

    const result = await as(world.adminHeaders, () =>
      revokeUserSessionsCommand({ userId: world.target.id }),
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    expect(await sessionCount(world.target.id)).toBe(0);
    expect(await sessionCount(world.bystander.id)).toBe(bystanderSessions + 1);
    expect(await sessionCount(world.admin.id)).toBe(adminSessions);
    expect(domainEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.sessions-revoked",
        scope: "user",
        organizationId: null,
        actorUserId: world.admin.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: world.target.id },
      },
    ]);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: world.target.id },
        select: { banned: true },
      }),
    ).toEqual({ banned: false });
  });

  it("the old session token no longer resolves to a session, even with the cookie cache disabled", async () => {
    const targetHeaders = await headersFor(world.target.id, world.orgB.id);
    const before = await auth.api.getSession({
      headers: targetHeaders,
      query: { disableCookieCache: true },
    });
    expect(before?.user.id).toBe(world.target.id);

    await as(world.adminHeaders, () =>
      revokeUserSessionsCommand({ userId: world.target.id }),
    );

    const after = await auth.api.getSession({
      headers: targetHeaders,
      query: { disableCookieCache: true },
    });
    expect(after).toBeNull();
  });

  it("an organization owner without a global admin role is denied and sessions stay", async () => {
    await headersFor(world.target.id, world.orgB.id);

    const result = await as(world.ownerBHeaders, () =>
      revokeUserSessionsCommand({ userId: world.target.id }),
    );

    expect(result).toEqual(FAILURES.denied.pl);
    expect(await sessionCount(world.target.id)).toBe(1);
    expect(domainEvents).toEqual([]);
  });

  it("an admin cannot revoke the sessions of a superadmin", async () => {
    const before = await sessionCount(world.superadmin.id);

    const result = await as(world.adminHeaders, () =>
      revokeUserSessionsCommand({ userId: world.superadmin.id }),
    );

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect(await sessionCount(world.superadmin.id)).toBe(before);
    expect(domainEvents).toEqual([]);
  });

  it("a superadmin without membership needs the confirmation of the active organization", async () => {
    await headersFor(world.target.id, world.orgB.id);

    const refused = await as(world.superadminHeaders, () =>
      revokeUserSessionsCommand({ userId: world.target.id }),
    );
    const wrongOrg = await as(world.superadminHeaders, () =>
      revokeUserSessionsCommand(
        { userId: world.target.id },
        confirmationFor(world.orgB.id),
      ),
    );

    expect(refused).toEqual(SERVICE_MODE_RESULT);
    expect(wrongOrg).toEqual(SERVICE_MODE_RESULT);
    expect(await sessionCount(world.target.id)).toBe(1);

    const accepted = await as(world.superadminHeaders, () =>
      revokeUserSessionsCommand(
        { userId: world.target.id },
        confirmationFor(world.orgA.id),
      ),
    );

    expect(accepted).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    expect(await sessionCount(world.target.id)).toBe(0);
    expect(domainEvents).toEqual([
      expect.objectContaining({
        name: "users.sessions-revoked",
        organizationId: null,
        serviceMode: false,
      }),
    ]);
  });

  it("an unknown user id is not found and nothing is emitted", async () => {
    const result = await as(world.adminHeaders, () =>
      revokeUserSessionsCommand({ userId: testId("ghost") }),
    );

    expect(result).toEqual(FAILURES.userNotFound.pl);
    expect(domainEvents).toEqual([]);
  });
});

describe("users.send-password-reset on real Postgres", () => {
  it("stores a reset token for the target, mails the generated link once and emits one event", async () => {
    const result = await as(world.adminHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    const rows = await resetRowsFor(world.target.id);
    expect(rows).toHaveLength(1);
    const token = rows[0]?.identifier.slice("reset-password:".length) ?? "";
    expect(token).toHaveLength(24);
    expect(mailCapture.sent).toHaveLength(1);
    const mail = mailCapture.sent[0];
    expect(mail?.to).toBe("target@b.example");
    expect(mail?.templateId).toBe("auth.password-reset");
    expect(mail?.delivery).toBe("direct");
    expect(mail?.sensitive).toBe(true);
    expect(mail?.text).toContain(
      `/reset-password/${token}?callbackURL=%2Freset-password`,
    );
    expect(domainEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.password-reset-sent",
        scope: "user",
        organizationId: null,
        actorUserId: world.admin.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: world.target.id },
      },
    ]);
    expect(JSON.stringify(domainEvents)).not.toContain("target@b.example");
  });

  it("the mailed link goes through the better-auth reset route to the reset-password page with the token", async () => {
    await as(world.adminHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );
    const resetUrl = (mailCapture.sent[0]?.props as { resetUrl: string })
      .resetUrl;
    const token = new URL(resetUrl).pathname.split("/").at(-1);

    const response = await auth.handler(new Request(resetUrl));

    expect(response.status).toBe(302);
    const location = new URL(
      response.headers.get("location") ?? "",
      "http://localhost:3000",
    );
    expect(location.pathname).toBe("/reset-password");
    expect(location.searchParams.get("token")).toBe(token);
    expect(location.searchParams.get("error")).toBeNull();
  });

  it("a suspended target is allowed and keeps the suspension", async () => {
    await prisma.user.update({
      where: { id: world.target.id },
      data: { banned: true, banReason: "fraud", banExpires: null },
    });

    const result = await as(world.adminHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: world.target.id },
        select: { banned: true, banReason: true },
      }),
    ).toEqual({ banned: true, banReason: "fraud" });
  });

  it("a failing mail is a success with the warning and no event", async () => {
    mailCapture.restore();
    mailCapture = captureMail({ fail: "mail.provider-failed" });

    const result = await as(world.adminHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id },
      warning: "mail-failed",
    });
    expect(domainEvents).toEqual([]);
  });

  it("an organization owner without a global admin role is denied: no token, no mail", async () => {
    const result = await as(world.ownerBHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );

    expect(result).toEqual(FAILURES.denied.pl);
    expect(await resetRowsFor(world.target.id)).toEqual([]);
    expect(mailCapture.sent).toEqual([]);
    expect(domainEvents).toEqual([]);
  });

  it("an admin cannot send a reset to a superadmin: no token, no mail", async () => {
    const result = await as(world.adminHeaders, () =>
      sendPasswordResetCommand({ userId: world.superadmin.id }),
    );

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect(await resetRowsFor(world.superadmin.id)).toEqual([]);
    expect(mailCapture.sent).toEqual([]);
    expect(domainEvents).toEqual([]);
  });

  it("a superadmin without membership needs the confirmation of the active organization: no token before it", async () => {
    const refused = await as(world.superadminHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );

    expect(refused).toEqual(SERVICE_MODE_RESULT);
    expect(await resetRowsFor(world.target.id)).toEqual([]);
    expect(mailCapture.sent).toEqual([]);

    const accepted = await as(world.superadminHeaders, () =>
      sendPasswordResetCommand(
        { userId: world.target.id },
        confirmationFor(world.orgA.id),
      ),
    );

    expect(accepted).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    expect(mailCapture.sent).toHaveLength(1);
  });

  it("two sends create two different tokens", async () => {
    await as(world.adminHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );
    await as(world.adminHeaders, () =>
      sendPasswordResetCommand({ userId: world.target.id }),
    );

    const rows = await resetRowsFor(world.target.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.identifier).not.toBe(rows[1]?.identifier);
  });
});
