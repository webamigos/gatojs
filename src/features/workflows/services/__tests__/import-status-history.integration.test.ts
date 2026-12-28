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
  const { paidInvoiceConfig } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return {
    default: {
      ...paidInvoiceConfig,
      security: { requestTenantGuard: "error" },
    },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { requestsRegistry } =
    await import("../../__tests__/requests-module-fixture");
  return requestsRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { paidInvoiceModules } =
    await import("../../__tests__/paid-invoice-access-fixture");
  return { modules: paidInvoiceModules };
});

import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import {
  changesIn,
  importHistory,
  importInJob,
  importOutcome,
  OLD_CHANGES,
  oldChange,
  stepsOf,
  type OldChange,
} from "../../__tests__/imported-history-fixture";
import { createInvoice } from "../../__tests__/invoice-world-fixture";
import { paidInvoiceWorkflow } from "../../__tests__/paid-invoice-workflow-fixture";
import {
  codeOf,
  createPaidInvoiceWorld,
  type PaidInvoiceWorld,
} from "../../__tests__/paid-invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  inJobOf,
  inRequestOf,
  jobContextOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import type { Workflow } from "../../define-workflow";

const NOW = "2027-03-10T10:00:00.000Z";
const UNKNOWN_ID = "01a27925-0900-7000-8000-00000000dead";

let world: PaidInvoiceWorld;
let invoice: RequestRow;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  probe.reset();
  world = await createPaidInvoiceWorld();
  invoice = world.invoice;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function aLongHistory(size: number): OldChange[] {
  const start = Date.parse("2020-01-02T00:00:00.000Z");
  return Array.from({ length: size }, (_, index) => {
    const to = index % 2 === 0 ? "draft" : "submitted";
    const from = index % 2 === 0 ? "submitted" : "draft";
    return {
      from: index === 0 ? null : from,
      to,
      at: new Date(start + index * 60_000),
      author: null,
    };
  });
}

function storedRecord({ id, organizationId }: RequestRow) {
  return prisma.invitation.findFirstOrThrow({ where: { id, organizationId } });
}

function nativeRow(
  overrides: Partial<{
    organizationId: string;
    workflow: string;
    recordId: string;
  }> = {},
) {
  return prisma.statusChange.create({
    data: {
      organizationId: world.orgA,
      workflow: "invoices.invoice",
      recordId: invoice.id,
      toStatus: "approved",
      ...overrides,
    },
  });
}

describe("the imported history of a record", () => {
  it("has the old dates and authors, and names who ran the import", async () => {
    await importInJob(invoice, { actorUserId: world.ola.userId });

    const common = {
      organizationId: world.orgA,
      workflow: "invoices.invoice",
      recordId: invoice.id,
      source: "import",
      actorUserId: world.ola.userId,
      serviceMode: false,
      impersonatedBy: null,
      approvalRound: null,
      approvalFor: [],
      keptValues: null,
    };
    expect(await changesIn(world.orgA)).toEqual([
      {
        ...common,
        transition: null,
        fromStatus: null,
        toStatus: "draft",
        reason: null,
        createdAt: new Date("2020-01-02T00:00:00.000Z"),
        importedAuthor: "J. Smith",
      },
      {
        ...common,
        transition: "submit",
        fromStatus: "draft",
        toStatus: "submitted",
        reason: null,
        createdAt: new Date("2020-01-03T00:00:00.000Z"),
        importedAuthor: null,
      },
      {
        ...common,
        transition: "approve",
        fromStatus: "submitted",
        toStatus: "approved",
        reason: "Within budget",
        createdAt: new Date("2020-01-05T00:00:00.000Z"),
        importedAuthor: "A. Jones",
      },
    ]);
    expect(await changesIn(world.orgB)).toEqual([]);
  });

  it("calls no hook, tells nobody and leaves the record as it is", async () => {
    const hook = vi.fn();
    const hooks = {
      refuse: () => hook("refuse") ?? "invoices.refused",
      check: async () => hook("check") ?? "invoices.refused",
      onTransition: async () => hook("onTransition"),
    };
    const { transitions } = paidInvoiceWorkflow;
    const workflow = {
      ...paidInvoiceWorkflow,
      transitions: {
        submit: { ...transitions.submit, ...hooks },
        approve: { ...transitions.approve, ...hooks },
        "mark-paid": { ...transitions["mark-paid"], ...hooks },
      },
    } as unknown as Workflow;
    const before = await storedRecord(invoice);

    await importInJob(invoice, { workflow, actorUserId: world.ola.userId });

    expect(await changesIn(world.orgA)).toHaveLength(3);
    expect(hook).not.toHaveBeenCalled();
    expect(probe.events).toEqual([]);
    expect(probe.jobs).toEqual([]);
    expect(probe.audits).toEqual([]);
    expect(await storedRecord(invoice)).toEqual(before);
  });

  it("needs no permission of the person who started the job", async () => {
    expect(
      await importOutcome(invoice, { actorUserId: world.anna.userId }),
    ).toBe("done");
    expect(await changesIn(world.orgA)).toHaveLength(3);
  });

  it("names nobody for a job that nobody started, or whose person is gone", async () => {
    const other = await createInvoice(world.anna, "700", "approved");
    await importInJob(invoice, { actorUserId: null });
    await prisma.user.delete({ where: { id: world.pay.userId } });
    await importInJob(other, { actorUserId: world.pay.userId });

    const rows = await changesIn(world.orgA);
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map(({ actorUserId }) => actorUserId))).toEqual(
      new Set([null]),
    );
  });

  it("takes nothing but the documented fields from the changes", async () => {
    const forged = {
      ...oldChange(null, "approved", "2020-01-02", { author: "J. Smith" }),
      id: UNKNOWN_ID,
      organizationId: world.orgB,
      workflow: "invoices.other",
      recordId: UNKNOWN_ID,
      source: "user",
      actorUserId: world.head.userId,
      serviceMode: true,
      impersonatedBy: world.support,
      createdAt: new Date("2019-01-01T00:00:00.000Z"),
      approvalRound: "round",
      approvalFor: ["invoices.approve-department"],
      keptValues: { paidOn: "2020-01-02" },
      importedAuthor: "Somebody else",
    } as OldChange;

    await importInJob(invoice, {
      changes: [forged],
      actorUserId: world.ola.userId,
    });

    expect(
      await prisma.statusChange.count({
        where: { id: UNKNOWN_ID, organizationId: world.orgA },
      }),
    ).toBe(0);
    expect(await changesIn(world.orgB)).toEqual([]);
    expect(await changesIn(world.orgA)).toEqual([
      {
        organizationId: world.orgA,
        workflow: "invoices.invoice",
        recordId: invoice.id,
        transition: null,
        fromStatus: null,
        toStatus: "approved",
        reason: null,
        source: "import",
        actorUserId: world.ola.userId,
        serviceMode: false,
        impersonatedBy: null,
        createdAt: new Date("2020-01-02T00:00:00.000Z"),
        approvalRound: null,
        approvalFor: [],
        keptValues: null,
        importedAuthor: "J. Smith",
      },
    ]);
  });

  it("stores a blank author and a blank reason as empty", async () => {
    await importInJob(invoice, {
      changes: [
        oldChange(null, "approved", "2020-01-02", {
          author: "  ",
          reason: " ",
        }),
      ],
    });

    expect(await changesIn(world.orgA)).toMatchObject([
      { importedAuthor: null, reason: null },
    ]);
  });

  it("accepts an author of 200 characters and a reason of 1,000", async () => {
    await importInJob(invoice, {
      changes: [
        oldChange(null, "approved", "2020-01-02", {
          author: "a".repeat(200),
          reason: "r".repeat(1_000),
        }),
      ],
    });

    const [row] = await changesIn(world.orgA);
    expect(row?.importedAuthor).toHaveLength(200);
    expect(row?.reason).toHaveLength(1_000);
  });

  it("can go through a retired status", async () => {
    const workflow = {
      ...paidInvoiceWorkflow,
      statuses: {
        ...paidInvoiceWorkflow.statuses,
        scanned: {
          labelKey: "status-scanned",
          badge: "outline",
          retired: true,
        },
      },
    } as Workflow;

    expect(
      await importOutcome(invoice, {
        workflow,
        changes: [
          oldChange(null, "scanned", "2020-01-02"),
          oldChange("scanned", "approved", "2020-01-03"),
        ],
      }),
    ).toBe("done");
    expect(await stepsOf(invoice)).toEqual([
      "import: null -> scanned",
      "import: scanned -> approved",
    ]);
  });
});

describe("the dates of an imported history", () => {
  it("get one millisecond each when they are the same day without a time", async () => {
    await importInJob(invoice, {
      changes: [
        oldChange(null, "draft", "2020-01-02"),
        oldChange("draft", "submitted", "2020-01-02"),
        oldChange("submitted", "approved", "2020-01-02"),
      ],
    });

    expect(await changesIn(world.orgA)).toMatchObject([
      { toStatus: "draft", createdAt: new Date("2020-01-02T00:00:00.000Z") },
      {
        toStatus: "submitted",
        createdAt: new Date("2020-01-02T00:00:00.001Z"),
      },
      {
        toStatus: "approved",
        createdAt: new Date("2020-01-02T00:00:00.002Z"),
      },
    ]);
  });

  it("keep the order when the next change is one millisecond after two equal ones", async () => {
    await importInJob(invoice, {
      changes: [
        oldChange(null, "draft", "2020-01-02T08:00:00.000Z"),
        oldChange("draft", "submitted", "2020-01-02T08:00:00.000Z"),
        oldChange("submitted", "approved", "2020-01-02T08:00:00.001Z"),
      ],
    });

    expect(await changesIn(world.orgA)).toMatchObject([
      { toStatus: "draft", createdAt: new Date("2020-01-02T08:00:00.000Z") },
      {
        toStatus: "submitted",
        createdAt: new Date("2020-01-02T08:00:00.001Z"),
      },
      {
        toStatus: "approved",
        createdAt: new Date("2020-01-02T08:00:00.002Z"),
      },
    ]);
  });

  it("can be this moment, but not a millisecond later", async () => {
    const changeAt = (at: string) => ({
      changes: [oldChange(null, "approved", at)],
    });

    expect(
      await importOutcome(invoice, changeAt("2027-03-10T10:00:00.001Z")),
    ).toBe("workflows.import-invalid");
    expect(await changesIn(world.orgA)).toEqual([]);

    expect(
      await importOutcome(invoice, changeAt("2027-03-10T10:00:00.000Z")),
    ).toBe("done");
  });
});

describe("a record that already has a history", () => {
  it("is refused when the same import runs again", async () => {
    await importInJob(invoice);
    const first = await changesIn(world.orgA);

    expect(await importOutcome(invoice)).toBe("workflows.history-exists");
    expect(await changesIn(world.orgA)).toEqual(first);
    expect(first).toHaveLength(3);
  });

  it("is refused when the history was made in the app", async () => {
    await nativeRow();

    expect(await importOutcome(invoice)).toBe("workflows.history-exists");
    expect(await stepsOf(invoice)).toEqual(["user: null -> approved"]);
  });

  it("is refused with its id in upper case", async () => {
    await importInJob(invoice);

    expect(
      await importOutcome({ ...invoice, id: invoice.id.toUpperCase() }),
    ).toBe("workflows.history-exists");
    expect(await changesIn(world.orgA)).toHaveLength(3);
  });

  it("is not a record with a history of another workflow, record or organization", async () => {
    await nativeRow({ workflow: "invoices.payment" });
    await nativeRow({ recordId: UNKNOWN_ID });
    await nativeRow({ organizationId: world.orgB });

    expect(await importOutcome(invoice)).toBe("done");
    expect(await stepsOf(invoice)).toEqual([
      "import: null -> draft",
      "import: draft -> submitted",
      "import: submitted -> approved",
      "user: null -> approved",
    ]);
  });

  it("leaves the transaction usable after the refusal", async () => {
    const ctx = jobContextOf(world.orgA);
    const run = () =>
      prisma.$transaction(async (tx) => {
        const attempt = () =>
          importHistory(tx, paidInvoiceWorkflow, ctx, invoice.id, OLD_CHANGES);
        return [await codeOf(attempt()), await codeOf(attempt())];
      });

    expect(await inJobOf(ctx, run)).toEqual([
      "done",
      "workflows.history-exists",
    ]);
    expect(await changesIn(world.orgA)).toHaveLength(3);
  });
});

describe("an import outside a job", () => {
  it.each([
    [
      "in a request",
      (fn: () => Promise<unknown>) => inRequestOf(world.ola, fn),
    ],
    [
      "in the organization of a job, but not in the job",
      (fn: () => Promise<unknown>) => runInOrganizationScope(world.orgA, fn),
    ],
    ["in no scope", (fn: () => Promise<unknown>) => fn()],
  ])(
    "is refused %s, also with a made-up context, and saves nothing",
    async (_where, runIn) => {
      const ctx = jobContextOf(world.orgA, { actorUserId: world.ola.userId });

      await expect(
        runIn(() =>
          prisma.$transaction((tx) =>
            importHistory(
              tx,
              paidInvoiceWorkflow,
              ctx,
              invoice.id,
              OLD_CHANGES,
            ),
          ),
        ),
      ).rejects.toThrow(/^importStatusHistory works only inside a job$/);

      expect(await changesIn(world.orgA)).toEqual([]);
    },
  );
});

describe("a record that the job does not have", () => {
  let foreign: RequestRow;

  beforeEach(async () => {
    foreign = await createInvoice(world.neighbour, "500", "approved");
  });

  it.each([
    ["of another organization", () => foreign.id],
    ["that does not exist", () => UNKNOWN_ID],
    ["without a valid id", () => "17"],
    ["without an id", () => undefined as unknown as string],
  ])("is not found when it is one %s", async (_what, idOf) => {
    expect(
      await importOutcome({ id: idOf(), organizationId: world.orgA }),
    ).toBe("workflows.record-not-found");
    expect(await changesIn(world.orgA)).toEqual([]);
    expect(await changesIn(world.orgB)).toEqual([]);
  });

  it("is not found also when its history exists in the other organization", async () => {
    await nativeRow({ organizationId: world.orgB, recordId: foreign.id });

    expect(
      await importOutcome({ id: foreign.id, organizationId: world.orgA }),
    ).toBe("workflows.record-not-found");
  });

  it("cannot be reached with a context that names the other organization", async () => {
    const ctx = jobContextOf(world.orgB);

    await expect(
      inJobOf({ organizationId: world.orgA }, () =>
        prisma.$transaction((tx) =>
          importHistory(tx, paidInvoiceWorkflow, ctx, foreign.id, OLD_CHANGES),
        ),
      ),
    ).rejects.toThrow(/organization/);
    expect(await changesIn(world.orgA)).toEqual([]);
    expect(await changesIn(world.orgB)).toEqual([]);
  });
});

describe("a history that is not valid", () => {
  const created = (overrides: Partial<OldChange>) => [
    oldChange(null, "approved", "2020-01-02", overrides),
  ];

  it.each<[string, string, OldChange[]]>([
    ["without any change", "approved", []],
    [
      "with a date before the previous one",
      "submitted",
      [
        oldChange(null, "draft", "2020-01-03"),
        oldChange("draft", "submitted", "2020-01-02"),
      ],
    ],
    [
      "with a date that is no date",
      "submitted",
      [
        oldChange(null, "draft", "2020-01-02"),
        oldChange("draft", "submitted", "not a date"),
      ],
    ],
    [
      "with a gap",
      "paid",
      [
        oldChange(null, "draft", "2020-01-02"),
        oldChange("draft", "submitted", "2020-01-03"),
        oldChange("approved", "paid", "2020-01-05"),
      ],
    ],
    [
      "whose first change comes from a status",
      "approved",
      [oldChange("submitted", "approved", "2020-01-02")],
    ],
    [
      "that is created twice",
      "approved",
      [
        oldChange(null, "draft", "2020-01-02"),
        oldChange(null, "approved", "2020-01-03"),
      ],
    ],
    [
      "with a change that changes nothing",
      "approved",
      [
        oldChange(null, "submitted", "2020-01-02"),
        oldChange("submitted", "submitted", "2020-01-03"),
        oldChange("submitted", "approved", "2020-01-04"),
      ],
    ],
    [
      "with an unknown status",
      "approved",
      [
        oldChange(null, "scanned", "2020-01-02"),
        oldChange("scanned", "approved", "2020-01-03"),
      ],
    ],
    [
      "with the name of a built-in property as a status",
      "approved",
      [
        oldChange(null, "constructor", "2020-01-02"),
        oldChange("constructor", "approved", "2020-01-03"),
      ],
    ],
    [
      "that ends in another status than the record",
      "approved",
      [
        oldChange(null, "draft", "2020-01-02"),
        oldChange("draft", "submitted", "2020-01-03"),
      ],
    ],
    [
      "with an unknown transition",
      "approved",
      created({ transition: "countersign" }),
    ],
    [
      "with the name of a built-in property as a transition",
      "approved",
      created({ transition: "constructor" }),
    ],
    [
      "with an author of 201 characters",
      "approved",
      created({ author: "a".repeat(201) }),
    ],
    [
      "with an author that cannot be stored",
      "approved",
      created({ author: "J.\u0000Smith" }),
    ],
    [
      "with a reason of 1,001 characters",
      "approved",
      created({ reason: "r".repeat(1_001) }),
    ],
    [
      "with a reason that cannot be stored",
      "approved",
      created({ reason: "late\ud800" }),
    ],
    [
      "with a date a millisecond before 1900",
      "approved",
      created({ at: new Date("1899-12-31T23:59:59.999Z") }),
    ],
    [
      "with a date before the range of the database",
      "approved",
      created({ at: new Date(-8e15) }),
    ],
    [
      "with a transition that does not start from the change's status",
      "approved",
      [
        oldChange(null, "draft", "2020-01-02"),
        oldChange("draft", "approved", "2020-01-03", { transition: "approve" }),
      ],
    ],
    [
      "with a transition that does not lead to the change's status",
      "paid",
      [
        oldChange(null, "draft", "2020-01-02"),
        oldChange("draft", "submitted", "2020-01-03"),
        oldChange("submitted", "paid", "2020-01-04", { transition: "approve" }),
      ],
    ],
    [
      "with a transition named for the creation of the record",
      "approved",
      created({ transition: "approve" }),
    ],
    ["with 1,001 changes", "draft", aLongHistory(1_001)],
    [
      "with an author that has a new line",
      "approved",
      created({ author: "A.\nJones" }),
    ],
    [
      "with an author that has a right-to-left override",
      "approved",
      created({ author: "A. Jones\u202Eevil" }),
    ],
    [
      "with a reason that has a right-to-left isolate",
      "approved",
      created({ reason: "Late\u2067paid" }),
    ],
  ])("is refused %s, and no row is saved", async (_what, status, changes) => {
    const record = await createInvoice(world.anna, "700", status);

    expect(await importOutcome(record, { changes })).toBe(
      "workflows.import-invalid",
    );
    expect(await changesIn(world.orgA)).toEqual([]);
  });
});

describe("the limits of an imported history", () => {
  it("can start on 1900-01-01 at midnight UTC", async () => {
    await importInJob(invoice, {
      changes: [oldChange(null, "approved", "1900-01-01T00:00:00.000Z")],
    });

    expect(await changesIn(world.orgA)).toMatchObject([
      { toStatus: "approved", createdAt: new Date("1900-01-01T00:00:00.000Z") },
    ]);
  });

  it("checks the given dates against this moment, not the ones moved by a millisecond", async () => {
    await importInJob(invoice, {
      changes: [
        oldChange(null, "draft", "2027-03-10T10:00:00.000Z"),
        oldChange("draft", "submitted", "2027-03-10T10:00:00.000Z"),
        oldChange("submitted", "approved", "2027-03-10T10:00:00.000Z"),
      ],
    });

    expect(await changesIn(world.orgA)).toMatchObject([
      { toStatus: "draft", createdAt: new Date("2027-03-10T10:00:00.000Z") },
      {
        toStatus: "submitted",
        createdAt: new Date("2027-03-10T10:00:00.001Z"),
      },
      {
        toStatus: "approved",
        createdAt: new Date("2027-03-10T10:00:00.002Z"),
      },
    ]);
  });

  it("moves equal dates a millisecond before this moment past it", async () => {
    await importInJob(invoice, {
      changes: [
        oldChange(null, "draft", "2027-03-10T09:59:59.999Z"),
        oldChange("draft", "submitted", "2027-03-10T09:59:59.999Z"),
        oldChange("submitted", "approved", "2027-03-10T09:59:59.999Z"),
      ],
    });

    expect(await changesIn(world.orgA)).toMatchObject([
      { toStatus: "draft", createdAt: new Date("2027-03-10T09:59:59.999Z") },
      {
        toStatus: "submitted",
        createdAt: new Date("2027-03-10T10:00:00.000Z"),
      },
      {
        toStatus: "approved",
        createdAt: new Date("2027-03-10T10:00:00.001Z"),
      },
    ]);
  });

  it("still refuses a given date after this moment that follows equal ones", async () => {
    const record = await createInvoice(world.anna, "700", "approved");

    expect(
      await importOutcome(record, {
        changes: [
          oldChange(null, "draft", "2027-03-10T10:00:00.000Z"),
          oldChange("draft", "submitted", "2027-03-10T10:00:00.000Z"),
          oldChange("submitted", "approved", "2027-03-10T10:00:00.002Z"),
        ],
      }),
    ).toBe("workflows.import-invalid");
    expect(await changesIn(world.orgA)).toEqual([]);
  });

  it("can have 1,000 changes", async () => {
    const record = await createInvoice(world.anna, "700", "submitted");

    expect(await importOutcome(record, { changes: aLongHistory(1_000) })).toBe(
      "done",
    );

    const rows = await changesIn(world.orgA);
    expect(rows).toHaveLength(1_000);
    expect(rows[0]).toMatchObject({
      fromStatus: null,
      toStatus: "draft",
      createdAt: new Date("2020-01-02T00:00:00.000Z"),
    });
    expect(rows[999]).toMatchObject({
      fromStatus: "draft",
      toStatus: "submitted",
      createdAt: new Date("2020-01-02T16:39:00.000Z"),
    });
  });

  it("keeps a reason with new lines and tabs, and an author in any language", async () => {
    await importInJob(invoice, {
      changes: [
        oldChange(null, "approved", "2020-01-02", {
          author: "Zoë Łódź-Ångström",
          reason: "Late\n\tpaid twice",
        }),
      ],
    });

    expect(await changesIn(world.orgA)).toMatchObject([
      { importedAuthor: "Zoë Łódź-Ångström", reason: "Late\n\tpaid twice" },
    ]);
  });
});

describe("the transition named in an imported change", () => {
  it("is accepted when the change is one of the statuses it starts from", async () => {
    const workflow = {
      ...paidInvoiceWorkflow,
      transitions: {
        ...paidInvoiceWorkflow.transitions,
        approve: {
          ...paidInvoiceWorkflow.transitions.approve,
          from: ["draft", "submitted"],
        },
      },
    } as unknown as Workflow;

    expect(
      await importOutcome(invoice, {
        workflow,
        changes: [
          oldChange(null, "draft", "2020-01-02"),
          oldChange("draft", "approved", "2020-01-03", {
            transition: "approve",
          }),
        ],
      }),
    ).toBe("done");
    expect(await changesIn(world.orgA)).toMatchObject([
      { transition: null, fromStatus: null, toStatus: "draft" },
      { transition: "approve", fromStatus: "draft", toStatus: "approved" },
    ]);
  });

  it("is refused when it does not describe the change, even if the status is reachable another way", async () => {
    expect(
      await importOutcome(invoice, {
        changes: [
          oldChange(null, "draft", "2020-01-02"),
          oldChange("draft", "submitted", "2020-01-03", {
            transition: "mark-paid",
          }),
          oldChange("submitted", "approved", "2020-01-04"),
        ],
      }),
    ).toBe("workflows.import-invalid");
    expect(await changesIn(world.orgA)).toEqual([]);
  });
});
