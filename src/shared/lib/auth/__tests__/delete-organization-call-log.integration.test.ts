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

const { deletes, failure } = vi.hoisted(() => {
  vi.stubEnv("MULTI_ORG", "true");
  return {
    deletes: [] as { model: string; rows: number }[],
    failure: { atBatch: 0 },
  };
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

// WHY: a layer over the two real clients; the tenant guard below it still checks every query.
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { Prisma } = await import("@/generated/prisma/client");
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  const batchesSoFar = () =>
    deletes.filter(({ model }) => model === "ApiCallLog").length;
  const watchDeletes = Prisma.defineExtension({
    query: {
      $allModels: {
        async deleteMany({ model, args, query }) {
          if (
            model === "ApiCallLog" &&
            batchesSoFar() + 1 === failure.atBatch
          ) {
            throw new Error("canceling statement due to statement timeout");
          }
          const result = await query(args);
          deletes.push({ model, rows: result.count ?? 0 });
          return result;
        },
      },
    },
  });
  return {
    ...original,
    prisma: original.prisma.$extends(watchDeletes),
    authPrisma: original.authPrisma.$extends(watchDeletes),
  };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";

let owner: { id: string };
let member: { id: string };
let stranger: { id: string };
let orgA: string;
let orgB: string;
let logs: LogCapture;

async function headersOf(userId: string, activeOrganizationId: string | null) {
  const { id } = await createSession({ userId, activeOrganizationId });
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

function deleteOrganization(organizationId: string, headers = new Headers()) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", "http://localhost:3000");
  return auth.handler(
    new Request("http://localhost:3000/api/auth/organization/delete", {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({ organizationId }),
    }),
  );
}

async function addCalls(organizationId: string, rows: number) {
  await prisma.$executeRaw`
    INSERT INTO api_call_logs
      (id, organization_id, credential_type, credential_id, operation,
       outcome, correlation_id)
    SELECT gen_random_uuid(), ${organizationId}::uuid, 'api_key', 'key',
      'organization.read', 'ok', gen_random_uuid()::text
    FROM generate_series(1, ${rows}::int)`;
}

async function leftOf(organizationId: string) {
  return {
    organizations: await prisma.organization.count({
      where: { id: organizationId },
    }),
    members: await prisma.member.count({ where: { organizationId } }),
    invitations: await prisma.invitation.count({ where: { organizationId } }),
    calls: await prisma.apiCallLog.count({ where: { organizationId } }),
  };
}

beforeEach(async () => {
  failure.atBatch = 0;
  await resetDatabase();
  owner = await createUser({ email: "owner@example.com" });
  member = await createUser({ email: "member@example.com" });
  stranger = await createUser({ email: "stranger@example.com" });
  ({ id: orgA } = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: owner.id, role: "owner" },
      { userId: member.id, role: "member" },
    ],
  }));
  ({ id: orgB } = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  }));
  await createInvitation({
    organizationId: orgA,
    inviterId: owner.id,
    email: "new@example.com",
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  await addCalls(orgB, 3);
  deletes.length = 0;
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
  vi.unstubAllEnvs();
});

describe("an owner deletes an organization with 12,001 rows in the call log", () => {
  beforeEach(async () => {
    await addCalls(orgA, 12_001);
  });

  it("removes the rows in 3 statements of at most 5,000 before the first member, and none of B", async () => {
    const response = await deleteOrganization(
      orgA,
      await headersOf(owner.id, orgA),
    );

    expect(response.status).toBe(200);
    expect(
      deletes.filter(({ model }) => ["ApiCallLog", "Member"].includes(model)),
    ).toEqual([
      { model: "ApiCallLog", rows: 5000 },
      { model: "ApiCallLog", rows: 5000 },
      { model: "ApiCallLog", rows: 2001 },
      { model: "Member", rows: 2 },
    ]);
    expect(await leftOf(orgA)).toEqual({
      organizations: 0,
      members: 0,
      invitations: 0,
      calls: 0,
    });
    expect(await leftOf(orgB)).toEqual({
      organizations: 1,
      members: 1,
      invitations: 0,
      calls: 3,
    });
  });

  it.each([1, 2, 3])(
    "keeps the organization, its members and invitations when batch %i fails, and a second try works",
    async (atBatch) => {
      const headers = await headersOf(owner.id, orgA);
      failure.atBatch = atBatch;

      const response = await deleteOrganization(orgA, headers);

      expect(response.status).toBe(500);
      expect(await leftOf(orgA)).toMatchObject({
        organizations: 1,
        members: 2,
        invitations: 1,
      });
      expect(await leftOf(orgB)).toMatchObject({ members: 1, calls: 3 });

      failure.atBatch = 0;
      expect((await deleteOrganization(orgA, headers)).status).toBe(200);
      expect(await leftOf(orgA)).toEqual({
        organizations: 0,
        members: 0,
        invitations: 0,
        calls: 0,
      });
    },
  );
});

describe("an owner deletes A while B is the active organization", () => {
  beforeEach(async () => {
    await addCalls(orgA, 7);
  });

  it.each([
    ["with no request scope open", (run: () => Promise<Response>) => run()],
    [
      "in the request scope of B",
      (run: () => Promise<Response>) =>
        runInRequestOrganization({ organizationId: orgB }, run),
    ],
  ])("removes the 7 rows of A %s", async (_label, start) => {
    const headers = await headersOf(owner.id, orgB);

    const response = await start(() => deleteOrganization(orgA, headers));

    expect(response.status).toBe(200);
    expect(deletes[0]).toEqual({ model: "ApiCallLog", rows: 7 });
    expect(await leftOf(orgA)).toMatchObject({ organizations: 0, calls: 0 });
    expect(await leftOf(orgB)).toMatchObject({ organizations: 1, calls: 3 });
    expect(
      logs.records.filter(
        ({ level, message }) =>
          level === "error" || message.startsWith("[TENANT]"),
      ),
    ).toEqual([]);
  });
});

describe("a caller who may not delete the organization", () => {
  beforeEach(async () => {
    await addCalls(orgA, 7);
  });

  it.each([
    ["a member", 403, () => headersOf(member.id, orgA)],
    ["a user of no organization", 400, () => headersOf(stranger.id, null)],
    ["a caller without a session", 401, async () => new Headers()],
  ])("%s gets %i and no row is deleted", async (_label, status, headers) => {
    const response = await deleteOrganization(orgA, await headers());

    expect(response.status).toBe(status);
    expect(deletes).toEqual([]);
    expect(await leftOf(orgA)).toEqual({
      organizations: 1,
      members: 2,
      invitations: 1,
      calls: 7,
    });
  });
});
