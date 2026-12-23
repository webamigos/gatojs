import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { DomainEvent } from "@/shared/lib/events";

const { received, handlerScopes, handler } = vi.hoisted(() => ({
  received: [] as unknown[],
  handlerScopes: [] as unknown[],
  handler: { fails: false },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { currentRequestOrganization } =
    await import("@/shared/lib/tenant-scope/request-organization");
  const record = (event: DomainEvent) => {
    received.push({
      name: event.name,
      organizationId: event.organizationId,
      actorUserId: event.actorUserId,
      scope: currentRequestOrganization(),
    });
  };
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    env: (await import("@gatojs/env")).createEnv([]),
    gatoConfig: (await import("@/gato.config")).default,
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "auth.signed-up": { id: "probe.signed-up", run: record },
          "users.invitation-accepted": { id: "probe.accepted", run: record },
          "organizations.member-added": { id: "probe.added", run: record },
        },
      },
    ],
    signupFieldDefinitions: [],
    signupHandlers: [
      {
        module: "probe",
        value: async ({ organizationId }: { organizationId: string }) => {
          handlerScopes.push({
            organizationId,
            scope: currentRequestOrganization(),
          });
          if (handler.fails) {
            throw new Error("handler down");
          }
        },
      },
    ],
  };
});

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import gatoConfig from "@/gato.config";
import { auth } from "@/shared/lib/auth";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

let orgA: { id: string };
let orgB: { id: string };
let invitationId: string;
let logs: LogCapture;

function setGuardMode(requestTenantGuard: "error" | "warn") {
  Object.assign(gatoConfig, { security: { requestTenantGuard } });
}

function signUp() {
  return auth.api.signUpEmail({
    body: {
      name: "Nina",
      email: "nina@b.example",
      password: "Test-password-123!",
      invitationId: createInvitationLinkValue({
        id: invitationId,
        email: "nina@b.example",
      }),
    } as { name: string; email: string; password: string },
  });
}

function signUpInA() {
  return runInRequestOrganization({ organizationId: orgA.id }, signUp);
}

function createdUser() {
  return prisma.user.findUniqueOrThrow({
    where: { email: "nina@b.example" },
    select: { id: true },
  });
}

function eventsInB(actorUserId: string) {
  const inB = {
    organizationId: orgB.id,
    actorUserId,
    scope: orgB.id,
  };
  return [
    { name: "auth.signed-up", ...inB },
    { name: "users.invitation-accepted", ...inB },
    { name: "organizations.member-added", ...inB },
  ];
}

beforeEach(async () => {
  setGuardMode("error");
  received.length = 0;
  handlerScopes.length = 0;
  handler.fails = false;
  await resetDatabase();
  const alice = await createUser({ email: "alice@both.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  const invitation = await createInvitation({
    organizationId: orgB.id,
    inviterId: alice.id,
    email: "nina@b.example",
    role: "admin",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  invitationId = invitation.id;
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a sign-up with an invitation to B inside the request scope of A", () => {
  it.each(["error", "warn"] as const)(
    "creates the user with one membership, in B, and no guard warning in %s mode",
    async (mode) => {
      setGuardMode(mode);

      await signUpInA();

      const user = await createdUser();
      await expect(
        prisma.member.findMany({
          where: { userId: user.id },
          select: { organizationId: true, role: true },
        }),
      ).resolves.toEqual([{ organizationId: orgB.id, role: "admin" }]);
      await expect(
        prisma.invitation.findUniqueOrThrow({
          where: { id: invitationId },
          select: { status: true },
        }),
      ).resolves.toEqual({ status: "accepted" });
      expect(
        logs.records.filter(({ message }) => message.startsWith("[TENANT]")),
      ).toEqual([]);
    },
  );

  it("delivers the sign-up events once, in B and in the scope of B", async () => {
    await signUpInA();

    const user = await createdUser();
    expect(received).toEqual(eventsInB(user.id));
  });

  it("keeps the sign-up handlers in the scope of the caller", async () => {
    await signUpInA();

    expect(handlerScopes).toEqual([
      { organizationId: orgB.id, scope: orgA.id },
    ]);
  });
});

describe("a sign-up with an invitation to B outside a request scope", () => {
  it("delivers the sign-up events once, in B and in the scope of B", async () => {
    await signUp();

    const user = await createdUser();
    expect(received).toEqual(eventsInB(user.id));
    expect(handlerScopes).toEqual([
      { organizationId: orgB.id, scope: undefined },
    ]);
  });
});

describe("a sign-up with an invitation to B whose sign-up handler fails", () => {
  async function expectUndoneSignup(run: () => Promise<unknown>) {
    handler.fails = true;

    await expect(run()).rejects.toMatchObject({
      status: "BAD_REQUEST",
      body: { code: "SIGNUP_HANDLER_FAILED" },
    });

    expect(handlerScopes).toHaveLength(1);
    await expect(
      prisma.user.findMany({ select: { email: true } }),
    ).resolves.toEqual([{ email: "alice@both.example" }]);
    await expect(
      prisma.member.findMany({
        where: { organizationId: orgB.id },
        select: { role: true, user: { select: { email: true } } },
      }),
    ).resolves.toEqual([
      { role: "owner", user: { email: "alice@both.example" } },
    ]);
    await expect(
      prisma.invitation.findUniqueOrThrow({
        where: { id: invitationId },
        select: { status: true },
      }),
    ).resolves.toEqual({ status: "pending" });
    expect(received).toEqual([]);
    expect(
      logs.records
        .filter(
          ({ level, message }) =>
            level === "error" || message.startsWith("[TENANT]"),
        )
        .map(({ message }) => message),
    ).toEqual(["[AUTH] Sign-up handler failed"]);
  }

  it("leaves no user and no membership, and the invitation pending, without a request scope", async () => {
    await expectUndoneSignup(signUp);
  });

  it.each(["error", "warn"] as const)(
    "leaves the same inside the request scope of A in %s mode",
    async (mode) => {
      setGuardMode(mode);

      await expectUndoneSignup(signUpInA);
    },
  );
});
