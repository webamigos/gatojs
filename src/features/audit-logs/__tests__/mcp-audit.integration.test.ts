import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string };
    },
  },
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "en"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { updateOrganizationTimezoneCommand } from "@/features/organizations/services/commands/update-timezone-command";
import { trackAudit } from "@/shared/lib/audit";
import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import {
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "@/shared/lib/auth/request-principal";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { listAuditLogsQuery } from "../services/queries/audit-log-queries";
import { getEntityAuditTrailQuery } from "../services/queries/audit-trail-query";

const CID = "0190a000-0000-7000-8000-000000000001";
const OTHER_CID = "0190a000-0000-7000-8000-000000000002";

type Ids = { id: string };

let anna: Ids;
let basia: Ids;
let orgA: Ids;
let orgB: Ids;

async function signInAs(user: Ids, organization: Ids): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role: "user" },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

function principalOf(
  user: Ids,
  organization: Ids,
  overrides: Partial<RequestPrincipal> = {},
): RequestPrincipal {
  return {
    channel: "mcp",
    userId: user.id,
    organizationId: organization.id,
    accountRole: "user",
    credentialId: "client-1",
    scopes: ["mcp:read"],
    correlationId: CID,
    ...overrides,
  };
}

function rowsOf(organization: Ids) {
  return prisma.auditLog.findMany({
    where: { organizationId: organization.id },
    orderBy: { createdAt: "asc" },
  });
}

function trackIn(
  organization: Ids,
  entityId: string,
  correlationId: string = CID,
): Promise<void> {
  return trackAudit({
    organizationId: organization.id,
    actorUserId: null,
    action: "delivery.received",
    entityType: "delivery",
    entityId,
    channel: "MCP",
    credentialId: "client-1",
    correlationId,
  });
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  anna = await createUser({ email: "anna@a.example" });
  basia = await createUser({ email: "basia@a.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: anna.id, role: "owner" },
      { userId: basia.id, role: "member" },
    ],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: basia.id, role: "owner" }],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a change whose audit row a subscriber writes", () => {
  it("under a principal has the MCP channel, the client and the correlation id, in its organization only", async () => {
    const result = await runWithRequestPrincipal(principalOf(anna, orgA), () =>
      updateOrganizationTimezoneCommand({ timezone: "Asia/Tokyo" }),
    );

    expect(result).toEqual({ success: true, data: { timezone: "Asia/Tokyo" } });
    const rows = await rowsOf(orgA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "organization.timezone_changed",
      userId: anna.id,
      channel: "MCP",
      credentialId: "client-1",
      correlationId: "0190a000-0000-7000-8000-000000000001",
      serviceMode: false,
      impersonatedBy: null,
    });
    expect(await rowsOf(orgB)).toEqual([]);
  });

  it("in a browser session has WEB, no client and no correlation id", async () => {
    await signInAs(anna, orgA);

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Asia/Tokyo",
    });

    expect(result).toEqual({ success: true, data: { timezone: "Asia/Tokyo" } });
    const rows = await rowsOf(orgA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "organization.timezone_changed",
      userId: anna.id,
      channel: "WEB",
      credentialId: null,
      correlationId: null,
    });
  });

  it("by two AI apps at the same time keeps each row with its own call", async () => {
    await Promise.all([
      runWithRequestPrincipal(principalOf(anna, orgA), () =>
        updateOrganizationTimezoneCommand({ timezone: "Asia/Tokyo" }),
      ),
      runWithRequestPrincipal(
        principalOf(basia, orgB, {
          credentialId: "client-2",
          correlationId: OTHER_CID,
        }),
        () => updateOrganizationTimezoneCommand({ timezone: "Asia/Seoul" }),
      ),
    ]);

    const rowsOfA = await rowsOf(orgA);
    const rowsOfB = await rowsOf(orgB);
    expect(rowsOfA).toHaveLength(1);
    expect(rowsOfA[0]).toMatchObject({
      credentialId: "client-1",
      correlationId: "0190a000-0000-7000-8000-000000000001",
    });
    expect(rowsOfB).toHaveLength(1);
    expect(rowsOfB[0]).toMatchObject({
      credentialId: "client-2",
      correlationId: "0190a000-0000-7000-8000-000000000002",
    });
  });
});

describe("a correlation id that is not an id", () => {
  it.each([
    ["too long for an index", randomBytes(5000).toString("hex")],
    ["with a NUL character, which the database refuses", "0190a000\u0000"],
  ])("%s costs only the id, not the row", async (_label, correlationId) => {
    await trackIn(orgA, "d-1", correlationId);

    const rows = await rowsOf(orgA);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entityId: "d-1",
      channel: "MCP",
      credentialId: "client-1",
      correlationId: null,
    });
  });
});

describe("two organizations with rows of the same correlation id", () => {
  beforeEach(async () => {
    await trackIn(orgA, "d-1");
    await trackIn(orgB, "d-1");
    await trackIn(orgB, "d-2");
  });

  it("each see only their own on the page, with the id", async () => {
    await signInAs(anna, orgA);
    const seenByA = await listAuditLogsQuery({});
    await signInAs(basia, orgB);
    const seenByB = await listAuditLogsQuery({});

    expect(seenByA.totalItems).toBe(1);
    expect(seenByA.items).toHaveLength(1);
    expect(seenByA.items[0]).toMatchObject({
      entityId: "d-1",
      channel: "MCP",
      correlationId: "0190a000-0000-7000-8000-000000000001",
    });
    expect(seenByB.totalItems).toBe(2);
    expect(seenByB.items.map(({ entityId }) => entityId).sort()).toEqual([
      "d-1",
      "d-2",
    ]);
  });

  it("cannot read the other's rows by asking for that id", async () => {
    await signInAs(anna, orgA);

    const result = await listAuditLogsQuery({
      correlationId: CID,
      organizationId: orgB.id,
    });

    expect(result.totalItems).toBe(1);
    expect(result.items.map(({ entityId }) => entityId)).toEqual(["d-1"]);
  });

  it("see only their own in the history of a record", async () => {
    await signInAs(anna, orgA);

    const history = await getEntityAuditTrailQuery("delivery", "d-1");

    expect(history).toHaveLength(1);
    expect(history?.[0]).toMatchObject({
      channel: "MCP",
      correlationId: "0190a000-0000-7000-8000-000000000001",
    });
    expect(await getEntityAuditTrailQuery("delivery", "d-2")).toEqual([]);
  });

  it("do not open the page to a member whose request carries that id", async () => {
    await expect(
      runWithRequestPrincipal(principalOf(basia, orgA), () =>
        listAuditLogsQuery({}),
      ),
    ).rejects.toBeInstanceOf(ModuleAccessDeniedError);
  });
});

describe("the audit log table", () => {
  it("has one index on the organization and the correlation id", async () => {
    const indexes = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'audit_logs'`;

    expect(
      indexes.filter(({ indexdef }) =>
        indexdef.endsWith(" (organization_id, correlation_id)"),
      ),
    ).toHaveLength(1);
  });
});
