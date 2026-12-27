import { Client, Pool } from "pg";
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
    default: { ...invoiceConfig, security: { requestTenantGuard: "error" } },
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
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

import type { Invitation } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  DECIDE,
  DEPARTMENT,
  FINANCE,
  invoiceWorkflow,
  withInvoiceApprove,
  withInvoiceNeeds,
  type InvoiceWorkflow,
} from "../../__tests__/invoice-workflow-fixture";
import {
  announced,
  approve,
  changeInvoice,
  createInvoice,
  createInvoiceWorld,
  outcomeOf,
  rejectionOf,
  roundOf,
  SUBMITTED_AT,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { requestLocale } from "../../__tests__/request-intl-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  inRequestOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import {
  approvalProgress,
  availableTransitions,
  loadApprovals,
} from "../../server";

const RECORDED = "submitted -> submitted";
const APPROVED = "submitted -> approved";
const ROUND = expect.stringMatching(/^[0-9a-f]{64}$/);

const withoutApprovals = withInvoiceApprove({ approvals: undefined });

let world: InvoiceWorld;
let big: RequestRow;
let small: RequestRow;

beforeEach(async () => {
  probe.reset();
  announced.length = 0;
  requestLocale.value = "en";
  world = await createInvoiceWorld();
  big = await createInvoice(world.anna, "12000");
  small = await createInvoice(world.anna, "500");
});

afterAll(async () => {
  await prisma.$disconnect();
});

function load({ id, organizationId }: RequestRow): Promise<Invitation> {
  return prisma.invitation.findFirstOrThrow({ where: { id, organizationId } });
}

async function menuOf(
  person: OrgContext,
  invoice: RequestRow,
  workflow = invoiceWorkflow,
) {
  const record = await load(invoice);
  return inRequestOf(person, () =>
    availableTransitions(workflow, person, record),
  );
}

async function namesOf(
  person: OrgContext,
  invoice: RequestRow,
  workflow = invoiceWorkflow,
): Promise<string[]> {
  return (await menuOf(person, invoice, workflow)).map(({ name }) => name);
}

async function approvalFor(
  person: OrgContext,
  invoice: RequestRow,
  workflow = invoiceWorkflow,
) {
  const menu = await menuOf(person, invoice, workflow);
  return menu.find(({ name }) => name === "approve")?.approval;
}

async function progressFor(
  person: OrgContext,
  invoice: RequestRow,
  workflow = invoiceWorkflow,
) {
  const record = await load(invoice);
  return inRequestOf(person, () => approvalProgress(workflow, person, record));
}

function addApproval(
  { userId, organizationId }: OrgContext,
  recordId: string,
  approvalRound: string,
  approvalFor: string[],
) {
  return prisma.statusChange.create({
    data: {
      organizationId,
      workflow: "invoices.invoice",
      recordId,
      transition: "approve",
      fromStatus: "submitted",
      toStatus: "submitted",
      actorUserId: userId,
      approvalRound,
      approvalFor,
    },
  });
}

async function sqlOf(work: () => Promise<unknown>): Promise<unknown[]> {
  const query = vi.spyOn(Client.prototype, "query");
  try {
    await work();
    return query.mock.calls.map(([statement]) => statement);
  } finally {
    query.mockRestore();
  }
}

describe("the menu of an invoice that needs two people", () => {
  it("shows the approval with its count and its round, and only there", async () => {
    expect(await approve(world.head, big)).toBe(RECORDED);

    expect(await menuOf(world.fin, big)).toStrictEqual([
      {
        name: "approve",
        to: "approved",
        label: "Approve",
        reason: null,
        destructive: false,
        approval: { given: 1, needed: 2, round: ROUND },
      },
      {
        name: "reject",
        to: "rejected",
        label: "Reject",
        reason: "required",
        destructive: true,
      },
      {
        name: "withdraw",
        to: "draft",
        label: "Withdraw",
        reason: null,
        destructive: false,
      },
    ]);
  });

  it("starts with no approval for everyone who can fill a place", async () => {
    const fresh = { given: 0, needed: 2, round: ROUND };

    expect(await approvalFor(world.head, big)).toStrictEqual(fresh);
    expect(await approvalFor(world.head2, big)).toStrictEqual(fresh);
    expect(await approvalFor(world.fin, big)).toStrictEqual(fresh);
    expect(await approvalFor(world.ola, big)).toStrictEqual(fresh);
  });

  it("hides the approval from the person who gave it and from the same role", async () => {
    await approve(world.head, big);

    expect(await namesOf(world.head, big)).toEqual(["reject", "withdraw"]);
    expect(await namesOf(world.head2, big)).toEqual(["reject", "withdraw"]);
  });

  it("hides the approval from people who hold none of the needed permissions", async () => {
    const decider = { ...world.head2, memberRole: "decider" };

    expect(await namesOf(decider, big)).toEqual(["reject", "withdraw"]);
    expect(await namesOf(world.anna, big)).toEqual(["withdraw"]);
  });

  it("hides the approval while impersonating, whatever the transition says", async () => {
    const workflow = withInvoiceApprove({
      blockedWhenImpersonating: undefined,
    });
    const impersonated = { ...world.fin, impersonatedBy: world.support };
    await approve(world.head, big, workflow);

    expect(await namesOf(impersonated, big, workflow)).toEqual([
      "reject",
      "withdraw",
    ]);
    expect(await namesOf(impersonated, small, workflow)).toEqual([
      "reject",
      "withdraw",
    ]);
  });

  it("hides the approval of an own invoice", async () => {
    const own = await createInvoice(world.ola, "12000");

    expect(await namesOf(world.ola, own)).toEqual(["reject", "withdraw"]);
  });

  it("is empty after the last approval", async () => {
    await approve(world.head, big);
    expect(await approve(world.fin, big)).toBe(APPROVED);

    expect(await menuOf(world.ola, big)).toEqual([]);
  });
});

describe("the menu of an invoice that needs one person", () => {
  it("has a round and no missing people", async () => {
    expect(await approvalFor(world.head, small)).toStrictEqual({
      given: 0,
      needed: 1,
      round: ROUND,
    });
  });

  it("does not offer the approval to finance", async () => {
    expect(await namesOf(world.fin, small)).toEqual(["reject", "withdraw"]);
  });
});

describe("the count of approvals", () => {
  it("is one for an owner who holds both permissions, and either role can follow", async () => {
    await approve(world.ola, big);
    const second = { given: 1, needed: 2, round: ROUND };

    expect(await approvalFor(world.head, big)).toStrictEqual(second);
    expect(await approvalFor(world.fin, big)).toStrictEqual(second);
    expect(await namesOf(world.ola, big)).toEqual(["reject", "withdraw"]);
  });

  it("counts filled places and not rows", async () => {
    const round = await roundOf(big);
    await addApproval(world.head, big.id, round, [
      "invoices.approve-department",
    ]);
    await addApproval(world.head2, big.id, round, [
      "invoices.approve-department",
    ]);

    expect(await approvalFor(world.fin, big)).toStrictEqual({
      given: 1,
      needed: 2,
      round: ROUND,
    });
    expect(await progressFor(world.anna, big)).toStrictEqual({
      given: 1,
      needed: 2,
      label: "1 of 2",
    });
  });

  it("does not offer a second place of one permission to the same person", async () => {
    const workflow = withInvoiceNeeds(() => [DECIDE, DECIDE]);
    await approve(world.head, big, workflow);

    expect(await namesOf(world.head, big, workflow)).toEqual([
      "reject",
      "withdraw",
    ]);
    expect(await approvalFor(world.head2, big, workflow)).toStrictEqual({
      given: 1,
      needed: 2,
      round: ROUND,
    });
  });

  it("follows each of three people", async () => {
    const workflow = withInvoiceNeeds(() => [DECIDE, DECIDE, DECIDE]);
    await approve(world.head, big, workflow);
    await approve(world.head2, big, workflow);

    expect(await approvalFor(world.fin, big, workflow)).toStrictEqual({
      given: 2,
      needed: 3,
      round: ROUND,
    });
    expect(await progressFor(world.anna, big, workflow)).toStrictEqual({
      given: 2,
      needed: 3,
      label: "2 of 3",
    });
  });

  it("starts again after the amount changed, and comes back with the old amount", async () => {
    await approve(world.head, big);

    await changeInvoice(big, { role: "13000" });
    expect(await approvalFor(world.head, big)).toStrictEqual({
      given: 0,
      needed: 2,
      round: ROUND,
    });
    expect(await progressFor(world.anna, big)).toStrictEqual({
      given: 0,
      needed: 2,
      label: "0 of 2",
    });

    await changeInvoice(big, { role: "12000" });
    expect(await namesOf(world.head, big)).toEqual(["reject", "withdraw"]);
    expect(await progressFor(world.anna, big)).toStrictEqual({
      given: 1,
      needed: 2,
      label: "1 of 2",
    });
  });

  it("starts again after a withdrawal and a new submission", async () => {
    await approve(world.head, big);
    const step = { recordId: big.id, reason: undefined };
    expect(
      await outcomeOf(world.anna, {
        ...step,
        transition: "withdraw",
        from: "submitted",
      }),
    ).toBe("submitted -> draft");
    expect(
      await outcomeOf(world.anna, {
        ...step,
        transition: "submit",
        from: "draft",
      }),
    ).toBe("draft -> submitted");

    expect(await approvalFor(world.head, big)).toStrictEqual({
      given: 0,
      needed: 2,
      round: ROUND,
    });
  });

  it("keeps the approval of a deleted account", async () => {
    await approve(world.head, big);
    await prisma.user.delete({ where: { id: world.head.userId } });

    expect(await approvalFor(world.fin, big)).toStrictEqual({
      given: 1,
      needed: 2,
      round: ROUND,
    });
    expect(await namesOf(world.head2, big)).toEqual(["reject", "withdraw"]);
  });
});

describe("the progress of an invoice", () => {
  it.each([
    ["en", "1 of 2"],
    ["pl", "1 z 2"],
  ] as const)("is in %s for the author: %s", async (locale, label) => {
    await approve(world.head, big);
    requestLocale.value = locale;

    expect(await progressFor(world.anna, big)).toStrictEqual({
      given: 1,
      needed: 2,
      label,
    });
  });

  it("is the same for everyone in the organization", async () => {
    await approve(world.head, big);
    const progress = { given: 1, needed: 2, label: "1 of 2" };

    expect(await progressFor(world.head, big)).toStrictEqual(progress);
    expect(await progressFor(world.fin, big)).toStrictEqual(progress);
    expect(
      await progressFor({ ...world.fin, impersonatedBy: world.support }, big),
    ).toStrictEqual(progress);
  });

  it("is missing when one approval is enough", async () => {
    expect(await progressFor(world.anna, small)).toBeNull();
  });

  it("is missing when nobody can approve in the current status", async () => {
    const draft = await createInvoice(world.anna, "12000", "draft");
    await approve(world.head, big);
    expect(await approve(world.fin, big)).toBe(APPROVED);
    const rejected = await createInvoice(world.anna, "12000");
    await approve(world.head, rejected);
    expect(await outcomeOf(world.fin, rejectionOf(rejected))).toBe(
      "submitted -> rejected",
    );

    expect(await progressFor(world.anna, draft)).toBeNull();
    expect(await progressFor(world.anna, big)).toBeNull();
    expect(await progressFor(world.anna, rejected)).toBeNull();
  });

  it("is missing in a workflow without approvals", async () => {
    expect(await progressFor(world.ola, big, withoutApprovals)).toBeNull();
  });
});

describe("the approvals of a list", () => {
  it("are one query for 50 invoices, and none for each of them", async () => {
    await prisma.invitation.createMany({
      data: Array.from({ length: 48 }, () => ({
        organizationId: world.orgA,
        inviterId: world.anna.userId,
        status: "submitted",
        role: "12000",
        email: "supplier@example.com",
        createdAt: SUBMITTED_AT,
      })),
    });
    await approve(world.head, big);
    const invoices = await prisma.invitation.findMany({
      where: { organizationId: world.orgA },
    });
    expect(invoices).toHaveLength(50);
    const { fin } = world;

    await inRequestOf(fin, async () => {
      let approvals: Awaited<ReturnType<typeof loadApprovals>>;
      const loading = await sqlOf(async () => {
        approvals = await loadApprovals(invoiceWorkflow, fin, invoices);
      });
      const labels = new Map<string, string | undefined>();
      const offers = new Map<string, number | undefined>();
      const showing = await sqlOf(async () => {
        for (const invoice of invoices) {
          const progress = await approvalProgress(
            invoiceWorkflow,
            fin,
            invoice,
            approvals,
          );
          const [first] = await availableTransitions(
            invoiceWorkflow,
            fin,
            invoice,
            approvals,
          );
          labels.set(invoice.id, progress?.label);
          offers.set(invoice.id, first?.approval?.given);
        }
      });

      expect(loading).toHaveLength(1);
      expect(showing).toEqual([]);
      expect(labels.get(big.id)).toBe("1 of 2");
      expect(labels.get(small.id)).toBeUndefined();
      expect(offers.get(big.id)).toBe(1);
      expect(offers.get(small.id)).toBeUndefined();
      labels.delete(big.id);
      labels.delete(small.id);
      offers.delete(big.id);
      offers.delete(small.id);
      expect(labels.size).toBe(48);
      expect(new Set(labels.values())).toEqual(new Set(["0 of 2"]));
      expect(new Set(offers.values())).toEqual(new Set([0]));
    });
  });

  it("are no query in a workflow without approvals", async () => {
    const record = await load(big);
    const { ola } = world;

    const sql = await inRequestOf(ola, () =>
      sqlOf(async () => {
        const approvals = await loadApprovals(withoutApprovals, ola, [record]);
        await availableTransitions(withoutApprovals, ola, record, approvals);
        await approvalProgress(withoutApprovals, ola, record, approvals);
        await availableTransitions(withoutApprovals, ola, record);
        await approvalProgress(withoutApprovals, ola, record);
      }),
    );

    expect(sql).toEqual([]);
  });

  it("can be loaded for an empty list", async () => {
    await expect(
      inRequestOf(world.fin, () =>
        loadApprovals(invoiceWorkflow, world.fin, []),
      ),
    ).resolves.toBeDefined();
  });

  it("hide the approval from the person who gave it", async () => {
    await approve(world.head, big);
    const records = [await load(big), await load(small)] as const;
    const { head } = world;

    const [forBig, forSmall] = await inRequestOf(head, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, head, records);
      return Promise.all(
        records.map((record) =>
          availableTransitions(invoiceWorkflow, head, record, approvals),
        ),
      );
    });

    expect(forBig?.map(({ name }) => name)).toEqual(["reject", "withdraw"]);
    expect(forSmall?.map(({ name }) => name)).toEqual([
      "approve",
      "reject",
      "withdraw",
    ]);
  });
});

describe("approvals that were loaded for other records", () => {
  it.each(["submitted", "draft"])(
    "are a mistake that names the workflow and the %s record",
    async (status) => {
      const other = await createInvoice(world.anna, "12000", status);
      const records = [await load(big)];
      const record = await load(other);
      const message = `workflow invoices.invoice: the approvals of record ${other.id} were not loaded`;
      const { fin } = world;

      await inRequestOf(fin, async () => {
        const approvals = await loadApprovals(invoiceWorkflow, fin, records);
        await expect(
          availableTransitions(invoiceWorkflow, fin, record, approvals),
        ).rejects.toThrow(message);
        await expect(
          approvalProgress(invoiceWorkflow, fin, record, approvals),
        ).rejects.toThrow(message);
      });
    },
  );

  it("are a mistake also after an empty list", async () => {
    const record = await load(big);
    const { fin } = world;

    await inRequestOf(fin, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, fin, []);
      await expect(
        availableTransitions(invoiceWorkflow, fin, record, approvals),
      ).rejects.toThrow(
        `workflow invoices.invoice: the approvals of record ${big.id} were not loaded`,
      );
    });
  });

  it("are not a mistake for loaded records without approvals", async () => {
    const draft = await createInvoice(world.anna, "12000", "draft");
    const records = [await load(big), await load(draft)] as const;
    const { fin } = world;

    const shown = await inRequestOf(fin, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, fin, records);
      return Promise.all(
        records.map(async (record) => [
          (
            await availableTransitions(invoiceWorkflow, fin, record, approvals)
          ).map(({ name }) => name),
          await approvalProgress(invoiceWorkflow, fin, record, approvals),
        ]),
      );
    });

    expect(shown).toEqual([
      [
        ["approve", "reject", "withdraw"],
        { given: 0, needed: 2, label: "0 of 2" },
      ],
      [["submit"], null],
    ]);
  });
});

describe("a record with its id in upper case", () => {
  it("has the same menu and progress, and its round is accepted", async () => {
    await approve(world.head, big);
    const record = await load(big);
    const upper = { ...record, id: big.id.toUpperCase() };
    expect(upper.id).not.toBe(record.id);
    const { head, fin } = world;

    const [menu, progress, own] = await inRequestOf(fin, async () => [
      await availableTransitions(invoiceWorkflow, fin, upper),
      await approvalProgress(invoiceWorkflow, fin, upper),
      await availableTransitions(invoiceWorkflow, head, upper),
    ]);

    expect(menu).toStrictEqual(await menuOf(fin, big));
    expect(menu[0]).toMatchObject({ approval: { given: 1, needed: 2 } });
    expect(own.map(({ name }) => name)).toEqual(["reject", "withdraw"]);
    expect(progress).toStrictEqual({ given: 1, needed: 2, label: "1 of 2" });
    expect(
      await outcomeOf(fin, {
        recordId: upper.id,
        transition: "approve",
        from: "submitted",
        round: menu[0]?.approval?.round,
      }),
    ).toBe(APPROVED);
  });

  it.each(["loaded", "shown"])(
    "is the record of a list also when only the %s one is in upper case",
    async (which) => {
      await approve(world.head, big);
      const lower = await load(big);
      const upper = { ...lower, id: big.id.toUpperCase() };
      const [loaded, shown] =
        which === "loaded" ? [upper, lower] : [lower, upper];
      const { fin } = world;

      await inRequestOf(fin, async () => {
        const approvals = await loadApprovals(invoiceWorkflow, fin, [loaded]);
        expect(
          await approvalProgress(invoiceWorkflow, fin, shown, approvals),
        ).toStrictEqual({ given: 1, needed: 2, label: "1 of 2" });
        const [first] = await availableTransitions(
          invoiceWorkflow,
          fin,
          shown,
          approvals,
        );
        expect(first?.approval).toStrictEqual({
          given: 1,
          needed: 2,
          round: ROUND,
        });
      });
    },
  );

  it("is named in lower case when it was not loaded", async () => {
    const upper = { ...(await load(big)), id: big.id.toUpperCase() };
    const { fin } = world;

    await inRequestOf(fin, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, fin, []);
      await expect(
        approvalProgress(invoiceWorkflow, fin, upper, approvals),
      ).rejects.toThrow(
        `workflow invoices.invoice: the approvals of record ${big.id} were not loaded`,
      );
    });
  });
});

describe("a definition at its limits", () => {
  it("shows the progress of the first transition with approvals", async () => {
    const { transitions } = invoiceWorkflow;
    const { approve: first, ...others } = transitions;
    const workflow = {
      ...invoiceWorkflow,
      transitions: {
        approve: first,
        ...others,
        reject: {
          ...transitions.reject,
          approvals: {
            covers: [],
            needs: () => [DECIDE, DECIDE, DECIDE],
          },
        },
      },
    };
    await approve(world.head, big);

    expect(await progressFor(world.anna, big, workflow)).toStrictEqual({
      given: 1,
      needed: 2,
      label: "1 of 2",
    });
  });
});

describe("a record whose rule for approvals is broken", () => {
  let logs: LogCapture;
  let bad: RequestRow;

  beforeEach(async () => {
    bad = await createInvoice(world.anna, "777");
    await approve(world.head, big);
    logs = captureLogs();
  });

  afterEach(() => {
    logs.restore();
  });

  function loggedValues(): unknown[][] {
    return logs.records
      .filter(({ level }) => level === "error")
      .map(({ attributes }) => Object.values(attributes ?? {}));
  }

  const brokenRules: [string, InvoiceWorkflow][] = [
    [
      "throws",
      withInvoiceNeeds(({ role, email }) => {
        if (role === "777") {
          throw new Error(`no rule for ${role} of ${email}`);
        }
        return [DEPARTMENT, FINANCE];
      }),
    ],
    [
      "asks for nobody",
      withInvoiceNeeds(({ role }) =>
        role === "777" ? [] : [DEPARTMENT, FINANCE],
      ),
    ],
  ];

  it.each(brokenRules)(
    "loses only its approval in a list when the rule %s",
    async (_rule, workflow) => {
      const records = [await load(bad), await load(big)] as const;
      const { fin } = world;

      const shown = await inRequestOf(fin, async () => {
        const approvals = await loadApprovals(workflow, fin, records);
        const views = [];
        for (const record of records) {
          const menu = await availableTransitions(
            workflow,
            fin,
            record,
            approvals,
          );
          views.push([
            menu.map(({ name }) => name),
            await approvalProgress(workflow, fin, record, approvals),
          ]);
        }
        return views;
      });

      expect(shown).toEqual([
        [["reject", "withdraw"], null],
        [
          ["approve", "reject", "withdraw"],
          { given: 1, needed: 2, label: "1 of 2" },
        ],
      ]);
      expect(loggedValues()).toEqual([
        expect.arrayContaining(["invoices.invoice", "approve", bad.id]),
      ]);
    },
  );

  it.each(brokenRules)(
    "is logged without its values when the rule %s",
    async (_rule, workflow) => {
      const record = await load(bad);
      const { fin } = world;

      await inRequestOf(fin, () => loadApprovals(workflow, fin, [record]));

      expect(loggedValues()).toHaveLength(1);
      const written = JSON.stringify(logs.records);
      expect(written).not.toContain("supplier@example.com");
      expect(written).not.toContain("no rule for");
      expect(written).not.toMatch(/\b777\b/);
    },
  );

  it.each(brokenRules)(
    "has a menu and no progress without a list too when the rule %s",
    async (_rule, workflow) => {
      expect(await namesOf(world.fin, bad, workflow)).toEqual([
        "reject",
        "withdraw",
      ]);
      expect(loggedValues()).toEqual([
        expect.arrayContaining(["invoices.invoice", "approve", bad.id]),
      ]);

      expect(await progressFor(world.fin, bad, workflow)).toBeNull();
      expect(loggedValues()).toHaveLength(2);
    },
  );

  it("is logged with its code and the name of the error", async () => {
    const record = await load(bad);
    const { fin } = world;
    const workflow = withInvoiceNeeds(() => {
      throw new RangeError("the budget of the supplier is missing");
    });

    await inRequestOf(fin, () => loadApprovals(workflow, fin, [record]));

    expect(logs.records).toHaveLength(1);
    expect(logs.records[0]).toMatchObject({
      level: "error",
      message: "An approval is hidden, because its needs is broken",
      attributes: {
        code: "WORKFLOW_APPROVAL_HIDDEN",
        workflow: "invoices.invoice",
        transition: "approve",
        recordId: bad.id,
        err: "RangeError",
      },
    });
    expect(JSON.stringify(logs.records)).not.toContain("budget");
  });

  it("is a mistake when the rule still worked while the approvals were loaded", async () => {
    let broken = false;
    const workflow = withInvoiceNeeds(() => {
      if (broken) {
        throw new RangeError("the budget of the supplier is missing");
      }
      return [DEPARTMENT, FINANCE];
    });
    const { fin } = world;

    await inRequestOf(fin, async () => {
      const approvals = await loadApprovals(workflow, fin, [await load(big)]);
      const again = await load(big);
      broken = true;
      for (const view of [availableTransitions, approvalProgress]) {
        await expect(view(workflow, fin, again, approvals)).rejects.toThrow(
          `workflow invoices.invoice: record ${big.id} is not the one whose approvals were loaded, load the approvals again`,
        );
      }
    });
    expect(JSON.stringify(logs.records)).not.toContain("budget");
  });

  it("is logged once for each broken record and transition of a load", async () => {
    const second = await createInvoice(world.anna, "777");
    const workflow = withInvoiceNeeds(() => []);
    const { transitions } = workflow;
    const both = {
      ...workflow,
      transitions: {
        ...transitions,
        reject: {
          ...transitions.reject,
          approvals: { covers: [], needs: () => [] },
        },
      },
    };
    const records = [await load(bad), await load(second)] as const;
    const { fin } = world;

    await inRequestOf(fin, () => loadApprovals(both, fin, records));

    const logged = loggedValues();
    expect(logged).toHaveLength(4);
    expect(logged).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(["invoices.invoice", "approve", bad.id]),
        expect.arrayContaining(["invoices.invoice", "reject", bad.id]),
        expect.arrayContaining(["invoices.invoice", "approve", second.id]),
        expect.arrayContaining(["invoices.invoice", "reject", second.id]),
      ]),
    );
  });

  it("keeps another transition with approvals", async () => {
    const workflow = withInvoiceNeeds(() => []);
    const { transitions } = workflow;
    const other = {
      ...workflow,
      transitions: {
        ...transitions,
        reject: {
          ...transitions.reject,
          approvals: { covers: [], needs: () => [DECIDE, DECIDE] },
        },
      },
    };

    const menu = await menuOf(world.fin, bad, other);

    expect(menu.map(({ name, approval }) => [name, approval])).toStrictEqual([
      ["reject", { given: 0, needed: 2, round: ROUND }],
      ["withdraw", undefined],
    ]);
  });

  it("is not logged in a status without approvals or in another organization", async () => {
    const workflow = withInvoiceNeeds(() => []);
    const draft = await createInvoice(world.anna, "777", "draft");
    const foreign = await createInvoice(world.neighbour, "777");
    const records = [await load(draft), await load(foreign)] as const;
    const { fin } = world;

    await inRequestOf(fin, () => loadApprovals(workflow, fin, records));

    expect(logs.records).toEqual([]);
  });
});

describe("a record that was read again after its approvals were loaded", () => {
  const LOAD_AGAIN = /load the approvals again/i;

  it.each([
    ["another amount", "submitted", { role: "13000" }],
    ["another number of people", "submitted", { role: "500" }],
    [
      "another submission",
      "submitted",
      { createdAt: new Date("2027-03-02T10:00:00.000Z") },
    ],
    ["a status that needs approvals now", "draft", { status: "submitted" }],
  ])("with %s is a mistake", async (_change, status, change) => {
    const invoice = await createInvoice(world.anna, "12000", status);
    const before = await load(invoice);
    await changeInvoice(invoice, change);
    const after = await load(invoice);
    const { head } = world;

    await inRequestOf(head, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, head, [before]);
      for (const view of [availableTransitions, approvalProgress]) {
        const error: unknown = await view(
          invoiceWorkflow,
          head,
          after,
          approvals,
        ).then(
          () => "no error",
          (thrown: unknown) => thrown,
        );
        expect(error).toMatchObject({
          message: expect.stringMatching(LOAD_AGAIN),
        });
        expect(error).toMatchObject({
          message: expect.stringContaining("workflow invoices.invoice"),
        });
        expect(error).toMatchObject({
          message: expect.stringContaining(invoice.id),
        });
      }
    });
  });

  it("with a change that no approval covers is the same record", async () => {
    await approve(world.head, big);
    const before = await load(big);
    await changeInvoice(big, {
      expiresAt: new Date("2027-05-01T10:00:00.000Z"),
    });
    const after = await load(big);
    const { fin } = world;

    await inRequestOf(fin, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, fin, [before]);
      expect(
        await approvalProgress(invoiceWorkflow, fin, after, approvals),
      ).toStrictEqual({ given: 1, needed: 2, label: "1 of 2" });
    });
  });
});

describe("approvals that were loaded for another workflow", () => {
  it.each(["submitted", "draft"])(
    "are a mistake for the same %s record",
    async (status) => {
      const invoice = await createInvoice(world.anna, "12000", status);
      const record = await load(invoice);
      const other = { ...invoiceWorkflow, key: "invoices.other" };
      const message = `workflow invoices.invoice: the approvals of record ${invoice.id} were not loaded`;
      const { fin } = world;

      await inRequestOf(fin, async () => {
        const approvals = await loadApprovals(other, fin, [record]);
        await expect(
          availableTransitions(invoiceWorkflow, fin, record, approvals),
        ).rejects.toThrow(message);
        await expect(
          approvalProgress(invoiceWorkflow, fin, record, approvals),
        ).rejects.toThrow(message);
      });
    },
  );
});

describe("the query for approvals", () => {
  it("reads only the approvals of the loaded rounds", async () => {
    const other = await createInvoice(world.anna, "12000");
    await approve(world.head, other);
    await approve(world.head, big);
    await changeInvoice(big, { role: "13000" });
    await approve(world.head2, big);
    const record = await load(big);
    const { fin } = world;
    const query = vi.spyOn(Pool.prototype, "query");

    try {
      await inRequestOf(fin, () =>
        loadApprovals(invoiceWorkflow, fin, [record]),
      );
      const answers = (await Promise.all(
        query.mock.results.map(({ value }) => value as unknown),
      )) as { rows: unknown[] }[];

      expect(answers).toHaveLength(1);
      expect(answers[0]?.rows).toHaveLength(1);
      expect(JSON.stringify(answers[0]?.rows)).toContain(world.head2.userId);
    } finally {
      query.mockRestore();
    }
  });
});

describe("two organizations", () => {
  it("do not share approvals, even with the same record and round", async () => {
    await addApproval(world.neighbour, big.id, await roundOf(big), [
      "invoices.approve-department",
    ]);
    const record = await load(big);
    const { head } = world;
    const nothingGiven = { given: 0, needed: 2, round: ROUND };

    const [listed, progress] = await inRequestOf(head, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, head, [record]);
      return [
        await availableTransitions(invoiceWorkflow, head, record, approvals),
        await approvalProgress(invoiceWorkflow, head, record, approvals),
      ];
    });

    expect(await approvalFor(head, big)).toStrictEqual(nothingGiven);
    expect(listed[0]).toMatchObject({
      name: "approve",
      approval: { given: 0, needed: 2 },
    });
    expect(progress).toStrictEqual({ given: 0, needed: 2, label: "0 of 2" });
  });

  it("show nothing of a record of the other one", async () => {
    await approve(world.head, big);

    expect(await menuOf(world.neighbour, big)).toEqual([]);
    expect(await progressFor(world.neighbour, big)).toBeNull();
  });

  it("show nothing of a foreign record that got into a list", async () => {
    const foreign = await createInvoice(world.neighbour, "12000");
    await addApproval(world.neighbour, foreign.id, await roundOf(foreign), [
      "invoices.approve-department",
    ]);
    await approve(world.head, big);
    const records = [await load(foreign), await load(big)] as const;
    const { fin } = world;

    const shown = await inRequestOf(fin, async () => {
      const approvals = await loadApprovals(invoiceWorkflow, fin, records);
      return Promise.all(
        records.map(async (record) => [
          (
            await availableTransitions(invoiceWorkflow, fin, record, approvals)
          ).map(({ name }) => name),
          (await approvalProgress(invoiceWorkflow, fin, record, approvals))
            ?.label,
        ]),
      );
    });

    expect(shown).toEqual([
      [[], undefined],
      [["approve", "reject", "withdraw"], "1 of 2"],
    ]);
  });
});
