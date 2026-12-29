import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { invoiceConfig } =
    await import("../../__tests__/invoice-access-fixture");
  return {
    default: {
      ...invoiceConfig,
      security: { requestTenantGuard: "error" },
      organizationRoles: {
        ...invoiceConfig.organizationRoles,
        author: {
          base: "member",
          label: { en: "Author", pl: "Autor" },
          permissions: [
            "invoices.submit",
            "invoices.decide",
            "invoices.approve-department",
          ],
        },
      },
    },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { invoiceModules } =
    await import("../../__tests__/invoice-modules-fixture");
  return { modules: invoiceModules };
});

import { seedTransition } from "@/features/workflows/seed";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";
import { runCommandInOrganization } from "@/shared/lib/tenant-scope/command-organization";
import { DomainError } from "@/shared/utils/error-handling";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { invoiceWorkflow } from "../../__tests__/invoice-workflow-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import type { RequestRow } from "../../__tests__/transition-world-fixture";
import type { StatusTransition } from "../../contracts/transition.schemas";

const OUTSIDE_A_SCRIPT =
  "seedTransition runs only in a script, outside a request, a command and a job";

interface SeedWorld {
  orgA: string;
  orgB: string;
  author: string;
  head: string;
  finance: string;
  plain: string;
  neighbour: string;
  banned: string;
  support: string;
}

let world: SeedWorld;
let invoice: RequestRow;
const announced: StatusTransition[] = [];

async function memberOf(
  organizationId: string,
  name: string,
  role: string,
): Promise<string> {
  const { id } = await createUser({ email: `${name}@example.com` });
  await prisma.member.create({ data: { organizationId, userId: id, role } });
  return id;
}

async function createSeedWorld(): Promise<SeedWorld> {
  await resetDatabase();
  const { id: orgA } = await createOrganization({
    name: "Acme",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  const { id: orgB } = await createOrganization({
    name: "Beta",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
  const banned = await memberOf(orgA, "banned", "head");
  await prisma.user.update({
    where: { id: banned },
    data: { banned: true, banExpires: null },
  });
  const { id: support } = await createUser({
    email: "support@example.com",
    role: "superadmin",
  });
  return {
    orgA,
    orgB,
    author: await memberOf(orgA, "author", "author"),
    head: await memberOf(orgA, "head", "head"),
    finance: await memberOf(orgA, "finance", "finance"),
    plain: await memberOf(orgA, "plain", "member"),
    neighbour: await memberOf(orgB, "neighbour", "owner"),
    banned,
    support,
  };
}

async function createInvoice(
  organizationId: string,
  inviterId: string,
  status: string,
): Promise<RequestRow> {
  return prisma.invitation.create({
    data: {
      organizationId,
      inviterId,
      status,
      role: "20000",
      email: "supplier@example.com",
      createdAt: new Date("2027-03-01T10:00:00.000Z"),
    },
    select: { id: true, organizationId: true },
  });
}

function record(change: StatusTransition): Promise<void> {
  announced.push(change);
  return Promise.resolve();
}

function approveAs(organizationId: string, userId: string, from = "submitted") {
  return seedTransition(
    invoiceWorkflow,
    { organizationId, userId },
    { recordId: invoice.id, transition: "approve", from },
    async (_tx, change) => record(change),
  );
}

async function codeOf(attempt: Promise<unknown>): Promise<string | undefined> {
  const error = await attempt.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(DomainError);
  return (error as DomainError).code;
}

async function statusOf({ id, organizationId }: RequestRow): Promise<string> {
  const { status } = await prisma.invitation.findFirstOrThrow({
    where: { id, organizationId },
    select: { status: true },
  });
  return status;
}

function changesOf(organizationId: string) {
  return prisma.statusChange.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

async function allChanges() {
  return [...(await changesOf(world.orgA)), ...(await changesOf(world.orgB))];
}

beforeEach(async () => {
  vi.stubEnv("TARGET_ENV", "test");
  probe.reset();
  announced.length = 0;
  world = await createSeedWorld();
  invoice = await createInvoice(world.orgA, world.author, "submitted");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("seedTransition with a member who may approve", () => {
  it("records the first approval as the member, with a SYSTEM audit and no event", async () => {
    const change = await approveAs(world.orgA, world.head);

    const rows = await allChanges();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: world.orgA,
      recordId: invoice.id,
      transition: "approve",
      fromStatus: "submitted",
      toStatus: "submitted",
      actorUserId: world.head,
      approvalFor: ["invoices.approve-department"],
      serviceMode: false,
      impersonatedBy: null,
    });
    expect(rows[0]?.approvalRound).toHaveLength(64);
    expect(change).toEqual({
      workflow: "invoices.invoice",
      recordId: invoice.id,
      statusChangeId: rows[0]?.id,
      transition: "approve",
      from: "submitted",
      to: "submitted",
    });
    expect(await statusOf(invoice)).toBe("submitted");
    expect(announced).toEqual([]);
    expect(probe.audits).toHaveLength(1);
    expect(probe.audits[0]).toMatchObject({
      organizationId: world.orgA,
      action: "workflow.approval_recorded",
      actorUserId: world.head,
      channel: "SYSTEM",
      serviceMode: false,
      impersonatedBy: null,
    });
  });

  it("approves the invoice with the second approval and tells the caller once", async () => {
    await approveAs(world.orgA, world.head);

    const change = await approveAs(world.orgA, world.finance);

    expect(change).toMatchObject({
      workflow: "invoices.invoice",
      recordId: invoice.id,
      transition: "approve",
      from: "submitted",
      to: "approved",
    });
    expect(await statusOf(invoice)).toBe("approved");
    expect(announced).toEqual([
      {
        workflow: "invoices.invoice",
        recordId: invoice.id,
        statusChangeId: change.statusChangeId,
        transition: "approve",
        from: "submitted",
        to: "approved",
      },
    ]);
    expect(probe.audits).toHaveLength(2);
    expect(probe.audits[1]).toMatchObject({
      action: "workflow.status_changed",
      actorUserId: world.finance,
      channel: "SYSTEM",
    });
    const rows = await allChanges();
    expect(rows.map(({ actorUserId }) => actorUserId)).toEqual([
      world.head,
      world.finance,
    ]);
  });

  it("refuses a second approval by the same member", async () => {
    await approveAs(world.orgA, world.head);

    expect(await codeOf(approveAs(world.orgA, world.head))).toBe(
      "workflows.already-approved",
    );
    expect(await allChanges()).toHaveLength(1);
    expect(await statusOf(invoice)).toBe("submitted");
  });

  it("refuses a transition the workflow does not declare", async () => {
    const attempt = seedTransition(
      invoiceWorkflow,
      { organizationId: world.orgA, userId: world.head },
      { recordId: invoice.id, transition: "pay", from: "submitted" },
      async (_tx, change) => record(change),
    );

    expect(await codeOf(attempt)).toBe("workflows.transition-not-allowed");
    expect(await allChanges()).toEqual([]);
    expect(await statusOf(invoice)).toBe("submitted");
    expect(announced).toEqual([]);
  });

  it("refuses the author of the invoice", async () => {
    expect(await codeOf(approveAs(world.orgA, world.author))).toBe(
      "invoices.own-invoice",
    );
    expect(await allChanges()).toEqual([]);
  });

  it("refuses a step from a status the record has left", async () => {
    await prisma.invitation.updateMany({
      where: { id: invoice.id, organizationId: world.orgA },
      data: { status: "approved" },
    });

    expect(await codeOf(approveAs(world.orgA, world.head, "submitted"))).toBe(
      "workflows.status-changed",
    );
    expect(await allChanges()).toEqual([]);
    expect(await statusOf(invoice)).toBe("approved");
  });

  it("rolls the change back when the caller's announce fails", async () => {
    await approveAs(world.orgA, world.head);

    await expect(
      seedTransition(
        invoiceWorkflow,
        { organizationId: world.orgA, userId: world.finance },
        { recordId: invoice.id, transition: "approve", from: "submitted" },
        async () => {
          throw new Error("the event bus is down");
        },
      ),
    ).rejects.toThrow("the event bus is down");
    expect(await statusOf(invoice)).toBe("submitted");
    expect(await allChanges()).toHaveLength(1);
  });
});

describe("seedTransition with an actor the organization does not allow", () => {
  it("refuses a plain member without the permission to decide", async () => {
    expect(await codeOf(approveAs(world.orgA, world.plain))).toBe(
      "core.denied",
    );
    expect(await allChanges()).toEqual([]);
  });

  it("refuses a member of another organization acting in this one", async () => {
    expect(await codeOf(approveAs(world.orgA, world.neighbour))).toBe(
      "core.denied",
    );
    expect(await allChanges()).toEqual([]);
    expect(await statusOf(invoice)).toBe("submitted");
  });

  it("does not find a record of another organization", async () => {
    expect(await codeOf(approveAs(world.orgB, world.neighbour))).toBe(
      "workflows.record-not-found",
    );
    expect(await allChanges()).toEqual([]);
    expect(await statusOf(invoice)).toBe("submitted");
  });

  it("refuses a member whose account is banned", async () => {
    expect(await codeOf(approveAs(world.orgA, world.banned))).toBe(
      "core.denied",
    );
    expect(await allChanges()).toEqual([]);
  });

  it("refuses a superadmin without a membership", async () => {
    expect(await codeOf(approveAs(world.orgA, world.support))).toBe(
      "core.denied",
    );
    expect(await allChanges()).toEqual([]);
  });
});

describe("seedTransition for a step without approvals", () => {
  it("submits a draft and tells the caller once", async () => {
    const draft = await createInvoice(world.orgA, world.author, "draft");

    const change = await seedTransition(
      invoiceWorkflow,
      { organizationId: world.orgA, userId: world.author },
      { recordId: draft.id, transition: "submit", from: "draft" },
      async (_tx, given) => record(given),
    );

    expect(change).toMatchObject({
      recordId: draft.id,
      transition: "submit",
      from: "draft",
      to: "submitted",
    });
    expect(await statusOf(draft)).toBe("submitted");
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({
      recordId: draft.id,
      from: "draft",
      to: "submitted",
    });
    expect(probe.audits).toHaveLength(1);
    expect(probe.audits[0]).toMatchObject({
      action: "workflow.status_changed",
      actorUserId: world.author,
      channel: "SYSTEM",
    });
  });
});

describe("seedTransition outside a seed script", () => {
  it("refuses TARGET_ENV=production before it touches anything", async () => {
    vi.stubEnv("TARGET_ENV", "production");

    const attempt = approveAs(world.orgA, world.head);

    await expect(attempt).rejects.toThrow(
      new Error("seeding is not allowed in TARGET_ENV=production"),
    );
    expect(await allChanges()).toEqual([]);
    expect(await statusOf(invoice)).toBe("submitted");
    expect(probe.audits).toEqual([]);
  });

  it("refuses to run inside a job", async () => {
    await expect(
      runInJobScope(() => approveAs(world.orgA, world.head)),
    ).rejects.toThrow(new Error(OUTSIDE_A_SCRIPT));
    expect(await allChanges()).toEqual([]);
    expect(probe.audits).toEqual([]);
  });

  it("refuses to run inside the scope of an organization", async () => {
    await expect(
      runInOrganizationScope(world.orgA, () =>
        approveAs(world.orgA, world.head),
      ),
    ).rejects.toThrow(new Error(OUTSIDE_A_SCRIPT));
    expect(await allChanges()).toEqual([]);
    expect(probe.audits).toEqual([]);
  });

  it("refuses to run inside the organization of a request", async () => {
    await expect(
      runInRequestOrganization({ organizationId: world.orgA }, () =>
        approveAs(world.orgA, world.head),
      ),
    ).rejects.toThrow(new Error(OUTSIDE_A_SCRIPT));
    expect(await allChanges()).toEqual([]);
    expect(await statusOf(invoice)).toBe("submitted");
    expect(probe.audits).toEqual([]);
  });

  it("refuses to run inside the organization of a command", async () => {
    await expect(
      runCommandInOrganization(
        { command: "requests.transition", organizationId: world.orgA },
        () => approveAs(world.orgA, world.head),
      ),
    ).rejects.toThrow(new Error(OUTSIDE_A_SCRIPT));
    expect(await allChanges()).toEqual([]);
    expect(await statusOf(invoice)).toBe("submitted");
    expect(probe.audits).toEqual([]);
  });
});
