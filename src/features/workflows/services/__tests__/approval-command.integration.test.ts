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
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { transitionInvoiceAs } from "../../__tests__/invoice-command-fixture";
import {
  approvalOf,
  createInvoice,
  createInvoiceWorld,
  rowsOf,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  statusOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import type { TransitionInput } from "../../contracts/transition.schemas";

const RECORDED = {
  success: true,
  data: { from: "submitted", to: "submitted" },
};
const APPROVED = { success: true, data: { from: "submitted", to: "approved" } };

let world: InvoiceWorld;
let big: RequestRow;
let input: TransitionInput;

beforeEach(async () => {
  probe.reset();
  world = await createInvoiceWorld();
  big = await createInvoice(world.anna, "12000");
  input = await approvalOf(big);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function giveRole({ userId, organizationId }: OrgContext, role: string) {
  await prisma.member.updateMany({
    where: { userId, organizationId },
    data: { role },
  });
}

function refused(code: string) {
  return { success: false, code };
}

describe("a project command that approves", () => {
  it("sends the event and the queued job only for the last approval", async () => {
    expect(await transitionInvoiceAs(world.head, input)).toMatchObject(
      RECORDED,
    );
    expect(probe.events).toEqual([]);
    expect(probe.jobs).toEqual([]);

    expect(await transitionInvoiceAs(world.fin, input)).toMatchObject(APPROVED);
    expect(probe.events).toMatchObject([
      {
        actorUserId: world.fin.userId,
        payload: { recordId: big.id, from: "submitted", to: "approved" },
      },
    ]);
    expect(probe.jobs).toHaveLength(1);
    expect(probe.audits).toMatchObject([
      { action: "workflow.approval_recorded" },
      { action: "workflow.status_changed" },
    ]);
  });

  it("undoes the last approval when the event cannot be queued", async () => {
    await transitionInvoiceAs(world.head, input);
    probe.queueIsDown = true;

    expect(await transitionInvoiceAs(world.fin, input)).toMatchObject(
      refused("requests.transition-failed"),
    );

    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toMatchObject([
      { actorUserId: world.head.userId },
    ]);
  });

  it("does not find an invoice of another organization", async () => {
    const foreign = await createInvoice(world.neighbour, "500");

    expect(
      await transitionInvoiceAs(world.ola, await approvalOf(foreign)),
    ).toMatchObject(refused("workflows.record-not-found"));
    expect(await statusOf(foreign)).toBe("submitted");
  });
});

describe("a role that changes between two approvals", () => {
  it("leaves the approval that was given before", async () => {
    await transitionInvoiceAs(world.head, input);
    await giveRole(world.head, "member");

    expect(await transitionInvoiceAs(world.fin, input)).toMatchObject(APPROVED);
  });

  it.each([
    ["member", "core.denied"],
    ["decider", "workflows.approval-not-needed"],
    ["head", "workflows.approval-not-needed"],
  ])("stops the last approver who has the role %s now", async (role, code) => {
    await transitionInvoiceAs(world.head, input);
    await giveRole(world.fin, role);

    expect(await transitionInvoiceAs(world.fin, input)).toMatchObject(
      refused(code),
    );
    expect(await statusOf(big)).toBe("submitted");
    expect(await rowsOf(big)).toHaveLength(1);
  });

  it("does not give a second place to a person with a new role", async () => {
    await transitionInvoiceAs(world.head, input);
    await giveRole(world.head, "finance");

    expect(await transitionInvoiceAs(world.head, input)).toMatchObject(
      refused("workflows.already-approved"),
    );
    expect(await statusOf(big)).toBe("submitted");
  });

  it("leaves the approval of a deleted account, without a person", async () => {
    await transitionInvoiceAs(world.head, input);
    await prisma.user.delete({ where: { id: world.head.userId } });

    expect(await transitionInvoiceAs(world.fin, input)).toMatchObject(APPROVED);
    expect(await rowsOf(big)).toMatchObject([
      { actorUserId: null, approvalFor: ["invoices.approve-department"] },
      { actorUserId: world.fin.userId, toStatus: "approved" },
    ]);
  });
});

describe("an approval by the support team", () => {
  const support = () => ({
    userId: world.support,
    organizationId: world.orgA,
    role: "superadmin",
  });
  const confirmation = () => ({
    serviceModeConfirmed: true,
    organizationId: world.orgA,
  });

  it("is refused in service mode without the confirmation", async () => {
    expect(await transitionInvoiceAs(support(), input)).toMatchObject(
      refused("core.service-mode-confirmation-required"),
    );
    expect(await rowsOf(big)).toEqual([]);
  });

  it("fills one place with the confirmation, and is marked", async () => {
    expect(
      await transitionInvoiceAs(support(), input, confirmation()),
    ).toMatchObject(RECORDED);
    expect(
      await transitionInvoiceAs(support(), input, confirmation()),
    ).toMatchObject(refused("workflows.already-approved"));

    expect(await statusOf(big)).toBe("submitted");
    expect(
      await prisma.statusChange.findMany({
        where: { organizationId: world.orgA },
        select: { actorUserId: true, serviceMode: true, toStatus: true },
      }),
    ).toEqual([
      { actorUserId: world.support, serviceMode: true, toStatus: "submitted" },
    ]);
  });

  it("is blocked in the session of a head of department", async () => {
    expect(
      await transitionInvoiceAs(
        { ...world.head, role: "user", impersonatedBy: world.support },
        input,
      ),
    ).toMatchObject(refused("core.impersonation-blocked"));
    expect(await rowsOf(big)).toEqual([]);
  });
});
