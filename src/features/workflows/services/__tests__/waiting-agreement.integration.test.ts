import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeEach, expect, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("../../__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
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

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  DECIDE,
  DEPARTMENT,
  FINANCE,
  invoiceWorkflow,
} from "../../__tests__/invoice-workflow-fixture";
import {
  approvalOf,
  createInvoice,
  createInvoiceWorld,
  outcomeOf,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  contextOf,
  inRequestOf,
} from "../../__tests__/transition-world-fixture";
import {
  invoices,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import { availableTransitions } from "../../server";
import { waitingRecords } from "../waiting-records";

type InvoiceTransitions = (typeof invoiceWorkflow)["transitions"];

type Transitions = InvoiceTransitions & {
  reopen: InvoiceTransitions["approve"];
};

let world: InvoiceWorld;

beforeEach(async () => {
  probe.reset();
  world = await createInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const needs = fc.array(fc.constantFrom(DECIDE, DEPARTMENT, FINANCE), {
  minLength: 1,
  maxLength: 3,
});
const decision = fc.constantFrom(true, undefined);

const definition = fc.record({
  approveNeeds: fc.option(needs, { freq: 4 }),
  approveDecision: decision,
  approvePermission: fc.constantFrom(DECIDE, null),
  authorIsRefused: fc.boolean(),
  rejectNeeds: fc.option(needs, { freq: 1 }),
  rejectDecision: decision,
  rejectPermission: fc.constantFrom(DECIDE, FINANCE, null),
  rejectIsBlocked: fc.constantFrom(true, undefined),
  reopenDecision: decision,
  reopenPermission: fc.constantFrom(DECIDE, FINANCE),
});

const record = fc.record({
  author: fc.constantFrom("anna" as const, "head" as const, "ola" as const),
  amount: fc.constantFrom("12000", "500"),
  status: fc.constantFrom(
    "submitted",
    "submitted",
    "submitted",
    "draft",
    "rejected",
    "approved",
    "unknown",
  ),
  approvers: fc.subarray(["head" as const, "fin" as const, "ola" as const]),
});

type Definition = typeof definition extends fc.Arbitrary<infer T> ? T : never;

function workflowOf(drawn: Definition): typeof invoiceWorkflow {
  const { approve, reject, submit, withdraw } = invoiceWorkflow.transitions;
  const { approveNeeds, rejectNeeds } = drawn;
  const transitions: Transitions = {
    submit,
    withdraw,
    approve: {
      ...approve,
      decision: approveNeeds === null ? drawn.approveDecision : undefined,
      permission: drawn.approvePermission,
      refuse: drawn.authorIsRefused ? approve.refuse : undefined,
      approvals:
        approveNeeds === null
          ? undefined
          : {
              covers: ["role", "email"],
              needs: ({ role }) =>
                role === "12000" ? approveNeeds : approveNeeds.slice(0, 1),
            },
    },
    reject: {
      ...reject,
      decision: rejectNeeds === null ? drawn.rejectDecision : undefined,
      permission: drawn.rejectPermission,
      blockedWhenImpersonating: drawn.rejectIsBlocked,
      approvals:
        rejectNeeds === null
          ? undefined
          : { covers: [], needs: () => rejectNeeds },
    },
    reopen: {
      from: ["approved", "rejected"],
      to: "submitted",
      permission: drawn.reopenPermission,
      labelKey: "transition-submit",
      decision: drawn.reopenDecision,
    },
  };
  return { ...invoiceWorkflow, transitions };
}

function decidingIn(drawn: Definition, status: string): string[] {
  if (status === "submitted") {
    const withApprovals = [
      ...(drawn.approveNeeds ? ["approve"] : []),
      ...(drawn.rejectNeeds ? ["reject"] : []),
    ];
    return withApprovals.length > 0
      ? withApprovals
      : [
          ...(drawn.approveDecision ? ["approve"] : []),
          ...(drawn.rejectDecision ? ["reject"] : []),
        ];
  }
  const canReopen = status === "approved" || status === "rejected";
  return canReopen && drawn.reopenDecision ? ["reopen"] : [];
}

function everybody(): [string, OrgContext][] {
  const { orgA, anna, head, head2, fin, ola, neighbour, support } = world;
  return [
    ["the author", anna],
    ["a head", head],
    ["another head", head2],
    ["finance", fin],
    ["the owner", ola],
    ["a neighbour", neighbour],
    ["a controller", { ...head2, memberRole: "controller" }],
    ["a decider", { ...head2, memberRole: "decider" }],
    ["support as finance", { ...fin, impersonatedBy: support }],
    ["support as the owner", { ...ola, impersonatedBy: support }],
    [
      "support in service mode",
      contextOf(support, orgA, { userRole: "superadmin", serviceMode: true }),
    ],
  ];
}

test.prop([definition, fc.array(record, { minLength: 4, maxLength: 6 })], {
  numRuns: 30,
})(
  "the list has exactly the records with a decision in the menu of the person",
  async (drawn, records) => {
    const { orgA: organizationId } = world;
    await prisma.statusChange.deleteMany({ where: { organizationId } });
    await prisma.invitation.deleteMany({ where: { organizationId } });
    const workflow = workflowOf(drawn);
    registerOnly({ invoices: [invoices({ workflow })] });
    for (const { author, amount, status, approvers } of records) {
      const invoice = await createInvoice(world[author], amount, status);
      if (drawn.approveNeeds !== null && status === "submitted") {
        const approval = await approvalOf(invoice, workflow);
        for (const name of approvers) {
          await outcomeOf(world[name], approval, workflow);
        }
      }
    }
    const stored = await prisma.invitation.findMany({
      where: { organizationId },
    });

    for (const [name, person] of everybody()) {
      const [listed, offered] = await inRequestOf(person, async () => {
        const { rows } = await waitingRecords(person, { limit: 50 });
        const menus = await Promise.all(
          stored.map(async (invoice) => ({
            id: invoice.id,
            deciding: decidingIn(drawn, invoice.status),
            menu: await availableTransitions(workflow, person, invoice),
          })),
        );
        return [
          rows.map(({ recordId }) => recordId),
          menus
            .filter(({ deciding, menu }) =>
              menu.some((transition) => deciding.includes(transition.name)),
            )
            .map(({ id }) => id),
        ];
      });

      expect(listed.toSorted(), name).toEqual(offered.toSorted());
    }
  },
);
