import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import gatoConfig from "@/gato.config";
import { auth } from "@/shared/lib/auth";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

let alice: { id: string };
let orgA: { id: string };
let orgB: { id: string };
let headers: Headers;
let logs: LogCapture;

function setGuardMode(requestTenantGuard: "error" | "warn") {
  Object.assign(gatoConfig, { security: { requestTenantGuard } });
}

async function headersFor(userId: string, organizationId: string) {
  const { id } = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function inviteTo(organizationId: string) {
  return auth.api.createInvitation({
    headers,
    body: { email: "new@example.com", role: "member", organizationId },
  });
}

function inA<T>(fn: () => Promise<T>): Promise<T> {
  return runInRequestOrganization({ organizationId: orgA.id }, fn);
}

function auditRows() {
  return withoutTenantScope("test: audit rows of every organization", () =>
    prisma.auditLog.findMany({
      select: {
        organizationId: true,
        userId: true,
        action: true,
        entityId: true,
      },
    }),
  );
}

function problemMessages() {
  return logs.records
    .filter(
      ({ level, message }) =>
        level === "error" || message.startsWith("[TENANT]"),
    )
    .map(({ message }) => message);
}

beforeEach(async () => {
  setGuardMode("error");
  await resetDatabase();
  alice = await createUser({ email: "alice@both.example", role: "admin" });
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
  headers = await headersFor(alice.id, orgA.id);
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("the audit row of an invitation sent through better-auth", () => {
  it.each(["error", "warn"] as const)(
    "belongs to B when A's request invites to B in %s mode",
    async (mode) => {
      setGuardMode(mode);

      const invitation = await inA(() => inviteTo(orgB.id));

      expect(invitation.organizationId).toBe(orgB.id);
      expect(await auditRows()).toEqual([
        {
          organizationId: orgB.id,
          userId: alice.id,
          action: "member.invited",
          entityId: invitation.id,
        },
      ]);
      expect(problemMessages()).toEqual([]);
    },
  );

  it("belongs to B when nothing opened a scope", async () => {
    const invitation = await inviteTo(orgB.id);

    expect(await auditRows()).toEqual([
      {
        organizationId: orgB.id,
        userId: alice.id,
        action: "member.invited",
        entityId: invitation.id,
      },
    ]);
    expect(problemMessages()).toEqual([]);
  });

  it("belongs to A when A's request invites to A", async () => {
    const invitation = await inA(() => inviteTo(orgA.id));

    expect(await auditRows()).toEqual([
      {
        organizationId: orgA.id,
        userId: alice.id,
        action: "member.invited",
        entityId: invitation.id,
      },
    ]);
    expect(problemMessages()).toEqual([]);
  });
});

describe("the audit row of a sign-up by invitation", () => {
  it("belongs to B when the sign-up runs in the request scope of A", async () => {
    const invitation = await createInvitation({
      organizationId: orgB.id,
      inviterId: alice.id,
      email: "nina@b.example",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    await inA(() =>
      auth.api.signUpEmail({
        body: {
          name: "Nina",
          email: "nina@b.example",
          password: "Test-password-123!",
          invitationId: createInvitationLinkValue({
            id: invitation.id,
            email: "nina@b.example",
          }),
        } as { name: string; email: string; password: string },
      }),
    );

    const nina = await prisma.user.findUniqueOrThrow({
      where: { email: "nina@b.example" },
      select: { id: true },
    });
    expect(await auditRows()).toEqual([
      {
        organizationId: orgB.id,
        userId: nina.id,
        action: "invitation.accepted",
        entityId: invitation.id,
      },
    ]);
    expect(problemMessages()).toEqual([]);
  });
});
