import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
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
  roundOf,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  inRequestOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import { applyTransition } from "../../api";
import type { TransitionView } from "../../contracts/status-view.types";
import { approvalProgress, availableTransitions } from "../../server";

type Approver = "head" | "head2" | "fin" | "ola";

interface Case {
  amount?: string;
  status?: string;
  author?: "anna" | "head";
  approvedBy?: Approver[];
  amountAfterwards?: string;
  workflow?: InvoiceWorkflow;
  expected: Record<"head" | "head2" | "fin" | "anna" | "asFin", string[]>;
}

const ALL = ["approve", "reject", "withdraw"];
const WITHOUT_APPROVE = ["reject", "withdraw"];
const AUTHOR = ["withdraw"];

let world: InvoiceWorld;

beforeEach(async () => {
  probe.reset();
  announced.length = 0;
  world = await createInvoiceWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

class Accepted extends Error {
  name = "Accepted";
}

async function engineAccepts(
  workflow: InvoiceWorkflow,
  person: OrgContext,
  input: { recordId: string; from: string; transition: string; round?: string },
): Promise<boolean> {
  try {
    return await prisma.$transaction(async (tx) => {
      await applyTransition(tx, workflow, person, {
        ...input,
        reason: "Checked",
      });
      throw new Accepted();
    });
  } catch (error) {
    if (error instanceof Accepted) {
      return true;
    }
    if (error instanceof DomainError) {
      return false;
    }
    throw error;
  }
}

async function acceptedOf(
  workflow: InvoiceWorkflow,
  person: OrgContext,
  invoice: RequestRow,
  from: string,
  listed: readonly TransitionView[],
): Promise<string[]> {
  const accepted: string[] = [];
  for (const transition of ["submit", "approve", "reject", "withdraw"]) {
    const shown = listed.find(({ name }) => name === transition);
    const round =
      shown === undefined
        ? await roundOf(invoice, workflow)
        : shown.approval?.round;
    const isAccepted = await inRequestOf(person, () =>
      engineAccepts(workflow, person, {
        recordId: invoice.id,
        from,
        transition,
        round,
      }),
    );
    if (isAccepted) {
      accepted.push(transition);
    }
  }
  return accepted;
}

describe("the menu and the engine", () => {
  it.each([
    [
      "a big invoice without approvals",
      {
        expected: {
          head: ALL,
          head2: ALL,
          fin: ALL,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "a big invoice that the head of department approved",
      {
        approvedBy: ["head"],
        expected: {
          head: WITHOUT_APPROVE,
          head2: WITHOUT_APPROVE,
          fin: ALL,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "a big invoice that finance approved",
      {
        approvedBy: ["fin"],
        expected: {
          head: ALL,
          head2: ALL,
          fin: WITHOUT_APPROVE,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "a big invoice that the owner approved",
      {
        approvedBy: ["ola"],
        expected: {
          head: ALL,
          head2: ALL,
          fin: ALL,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "a big invoice whose amount changed after an approval",
      {
        approvedBy: ["head"],
        amountAfterwards: "13000",
        expected: {
          head: ALL,
          head2: ALL,
          fin: ALL,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "a small invoice",
      {
        amount: "500",
        expected: {
          head: ALL,
          head2: ALL,
          fin: WITHOUT_APPROVE,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "an invoice that needs any two people",
      {
        workflow: withInvoiceNeeds(() => [DECIDE, DECIDE]),
        approvedBy: ["head"],
        expected: {
          head: WITHOUT_APPROVE,
          head2: ALL,
          fin: ALL,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "a transition that does not mention impersonation",
      {
        workflow: withInvoiceApprove({ blockedWhenImpersonating: undefined }),
        approvedBy: ["head"],
        expected: {
          head: WITHOUT_APPROVE,
          head2: WITHOUT_APPROVE,
          fin: ALL,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "an invoice of the head of department",
      {
        author: "head",
        expected: {
          head: WITHOUT_APPROVE,
          head2: ALL,
          fin: ALL,
          anna: AUTHOR,
          asFin: WITHOUT_APPROVE,
        },
      },
    ],
    [
      "a draft",
      {
        status: "draft",
        expected: {
          head: ["submit"],
          head2: ["submit"],
          fin: ["submit"],
          anna: ["submit"],
          asFin: ["submit"],
        },
      },
    ],
    [
      "an approved invoice",
      {
        status: "approved",
        expected: { head: [], head2: [], fin: [], anna: [], asFin: [] },
      },
    ],
  ] satisfies [string, Case][])(
    "agree for every person on %s",
    async (
      _case,
      {
        amount = "12000",
        status = "submitted",
        author = "anna",
        approvedBy = [],
        amountAfterwards = amount,
        workflow = invoiceWorkflow,
        expected,
      }: Case,
    ) => {
      const invoice = await createInvoice(world[author], amount, status);
      for (const approver of approvedBy) {
        expect(await approve(world[approver], invoice, workflow)).toBe(
          "submitted -> submitted",
        );
      }
      await changeInvoice(invoice, { role: amountAfterwards });
      const record = await prisma.invitation.findFirstOrThrow({
        where: { id: invoice.id, organizationId: world.orgA },
      });
      const { head, head2, fin, anna } = world;
      const people = {
        head,
        head2,
        fin,
        anna,
        asFin: { ...fin, impersonatedBy: world.support },
      };

      const listed: Record<string, string[]> = {};
      const accepted: Record<string, string[]> = {};
      for (const [name, person] of Object.entries(people)) {
        const menu = await inRequestOf(person, () =>
          availableTransitions(workflow, person, record),
        );
        listed[name] = menu.map((transition) => transition.name);
        accepted[name] = await acceptedOf(
          workflow,
          person,
          invoice,
          status,
          menu,
        );
      }

      expect(listed).toEqual(expected);
      expect(accepted).toEqual(expected);
    },
  );
});

describe("the count in the menu", () => {
  test.prop(
    [
      fc.array(fc.constantFrom(DECIDE, DEPARTMENT, FINANCE), {
        minLength: 1,
        maxLength: 3,
      }),
      fc.shuffledSubarray<Approver>(["head", "head2", "fin", "ola"], {
        minLength: 4,
      }),
    ],
    { numRuns: 15 },
  )(
    "misses one approval exactly when the next one changes the status",
    async (needs, approvers) => {
      const workflow = withInvoiceNeeds(() => needs);
      const invoice = await createInvoice(world.anna, "12000");
      const record = await prisma.invitation.findFirstOrThrow({
        where: { id: invoice.id, organizationId: world.orgA },
      });

      for (const name of approvers) {
        const person = world[name];
        const [menu, progress] = await inRequestOf(person, async () => [
          await availableTransitions(workflow, person, record),
          await approvalProgress(workflow, person, record),
        ]);
        const approval = menu.find(
          (transition) => transition.name === "approve",
        )?.approval;
        const outcome = await approve(person, invoice, workflow);

        if (approval === undefined) {
          expect(outcome).toBe("workflows.approval-not-needed");
          continue;
        }
        const { given, needed } = approval;
        expect(needed).toBe(needs.length);
        expect(progress && [progress.given, progress.needed]).toEqual(
          needed === 1 ? null : [given, needed],
        );
        expect(outcome).toBe(
          given + 1 === needed
            ? "submitted -> approved"
            : "submitted -> submitted",
        );
        if (outcome === "submitted -> approved") {
          return;
        }
      }
    },
  );
});
