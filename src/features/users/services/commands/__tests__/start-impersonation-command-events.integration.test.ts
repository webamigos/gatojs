import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";
import type { DomainEvent } from "@/shared/lib/events";

const { headerStore, cookieStore, received } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  cookieStore: { set: vi.fn(), get: vi.fn(), delete: vi.fn() },
  received: [] as DomainEvent[],
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  const record = (event: DomainEvent) => {
    received.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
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
          "users.impersonation-started": {
            id: "probe.impersonation-started",
            run: record,
          },
          "users.impersonation-stopped": {
            id: "probe.impersonation-stopped",
            run: record,
          },
        },
      },
    ],
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
  cookies: vi.fn(async () => cookieStore),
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
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: vi.fn(async () => undefined),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { startImpersonationCommand } from "../start-impersonation-command";
import { translationState } from "./users-translations-double";
import { testId } from "@/test/ids";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

type Ids = { id: string };

let world: {
  superadmin: Ids;
  target: Ids;
  orphan: Ids;
  orgA: Ids;
  orgB: Ids;
  superadminHeaders: Headers;
};

async function headersFor(userId: string, activeOrganizationId: string) {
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

function startAsSuperadmin(userId: string, reason: string) {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(world.superadminHeaders, () =>
    startImpersonationCommand(
      { userId, reason },
      { serviceModeConfirmed: true, organizationId: world.orgB.id },
    ),
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  received.length = 0;
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const target = await createUser({ email: "target@a.example" });
  const orphan = await createUser({ email: "orphan@nowhere.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: target.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: superadmin.id, role: "member" }],
  });
  world = {
    superadmin,
    target,
    orphan,
    orgA,
    orgB,
    superadminHeaders: await headersFor(superadmin.id, orgB.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("users.start-impersonation events on the real auth", () => {
  it("a successful start emits exactly one users.impersonation-started in the target's organization", async () => {
    const result = await startAsSuperadmin(world.target.id, "TICKET-42");

    expect(result.success).toBe(true);
    const session = await prisma.session.findFirstOrThrow({
      where: { userId: world.target.id, impersonatedBy: { not: null } },
      select: { id: true, expiresAt: true },
    });
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.impersonation-started",
        scope: "organization",
        organizationId: world.orgA.id,
        actorUserId: world.superadmin.id,
        serviceMode: true,
        impersonatedBy: null,
        payload: {
          targetUserId: world.target.id,
          reason: "TICKET-42",
          sessionId: session.id,
          expiresAt: session.expiresAt.toISOString(),
        },
      },
    ]);
  });

  it("the stored reason is trimmed in the event too", async () => {
    await startAsSuperadmin(world.target.id, "  TICKET-42  ");

    expect(received.map((event) => event.payload)).toEqual([
      expect.objectContaining({ reason: "TICKET-42" }),
    ]);
  });

  it.each([
    ["a blank reason", () => ({ userId: world.target.id, reason: "   " })],
    [
      "a target without an organization",
      () => ({ userId: world.orphan.id, reason: "TICKET-1" }),
    ],
    [
      "an unknown user",
      () => ({ userId: testId("u-nope"), reason: "TICKET-1" }),
    ],
  ])("%s emits nothing", async (_label, input) => {
    const { userId, reason } = input();

    const result = await startAsSuperadmin(userId, reason);

    expect(result.success).toBe(false);
    expect(received).toEqual([]);
    expect(
      await prisma.session.count({ where: { impersonatedBy: { not: null } } }),
    ).toBe(0);
  });
});
