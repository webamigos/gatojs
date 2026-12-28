import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { invoiceConfig } =
    await import("../../__tests__/invoice-access-fixture");
  return { default: invoiceConfig };
});
vi.mock("@/modules.data.generated", async () => {
  const { invoiceModules } =
    await import("../../__tests__/invoice-modules-fixture");
  return { modules: invoiceModules };
});

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import {
  DEPARTMENT,
  FINANCE,
  invoiceWorkflow,
  withInvoiceApprove,
} from "../../__tests__/invoice-workflow-fixture";
import {
  RECORD_LOCK_SQL,
  recordingLock,
} from "../../__tests__/record-lock-fixture";
import { applyTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../../define-workflow";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";
const PERSON_ID = "01a27925-0900-7000-8000-0000000000a1";

const SUPPORT_ID = "01a27925-0900-7000-8000-0000000000ff";

const input: TransitionInput = {
  recordId: "01a27925-0900-7000-8000-000000000001",
  transition: "approve",
  from: "submitted",
};

const owner: OrgContext = {
  userId: PERSON_ID,
  organizationId: ORGANIZATION_ID,
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

function member(memberRole: string): OrgContext {
  return { ...owner, orgRole: "member", memberRole };
}

function jobOf(actorUserId: string | null) {
  return {
    ...createTestJobContext({ organizationId: ORGANIZATION_ID, actorUserId }),
    organizationId: ORGANIZATION_ID,
  };
}

async function attempt(
  actor: Parameters<typeof applyTransition>[2],
  changes: Partial<TransitionInput> = {},
  workflow: Workflow = invoiceWorkflow,
) {
  const touched: string[] = [];
  const lock = recordingLock();
  const database = new Proxy(
    {},
    {
      get(_target, name) {
        touched.push(String(name));
        if (name === "$executeRaw") {
          return lock.$executeRaw;
        }
        throw new Error("the database was reached");
      },
    },
  ) as WorkflowTransaction;
  const refused: unknown = await applyTransition(database, workflow, actor, {
    ...input,
    ...changes,
  }).catch((error: unknown) => error);
  return { refused, touched, locks: lock.taken };
}

function refusal(code: string) {
  return {
    refused: expect.objectContaining({ name: "DomainError", code }),
    touched: [],
    locks: [],
  };
}

const invoiceLock = {
  sql: RECORD_LOCK_SQL,
  values: [
    "workflow:invoices.invoice:01a27925-0900-7000-8000-000000000001",
    "01a27925-0900-7000-8000-00000000000a",
  ],
};

describe("an approval that is refused before the record is read", () => {
  it.each(["member", "outsider"])(
    "is denied to the role %s, which does not decide",
    async (role) => {
      expect(await attempt(member(role))).toEqual(refusal("core.denied"));
    },
  );

  it("is blocked for an impersonated head of department", async () => {
    expect(
      await attempt({
        ...member("head"),
        impersonatedBy: SUPPORT_ID,
      }),
    ).toEqual(refusal("core.impersonation-blocked"));
  });

  it.each([
    ["two approvals are needed", [DEPARTMENT, FINANCE]],
    ["one approval is needed", [DEPARTMENT]],
  ])(
    "is blocked while impersonating without blockedWhenImpersonating, when %s",
    async (_when, needs) => {
      const workflow = withInvoiceApprove({
        blockedWhenImpersonating: undefined,
        approvals: { covers: [], needs: () => needs },
      });

      expect(
        await attempt(
          { ...member("head"), impersonatedBy: SUPPORT_ID },
          {},
          workflow,
        ),
      ).toEqual(refusal("core.impersonation-blocked"));
    },
  );

  it("is denied first, then blocked while impersonating, then asked for a reason", async () => {
    const workflow = withInvoiceApprove({
      blockedWhenImpersonating: undefined,
      reason: "required",
    });
    const impersonated = { impersonatedBy: SUPPORT_ID };

    expect(
      await attempt({ ...member("member"), ...impersonated }, {}, workflow),
    ).toEqual(refusal("core.denied"));
    expect(
      await attempt({ ...member("head"), ...impersonated }, {}, workflow),
    ).toEqual(refusal("core.impersonation-blocked"));
  });

  it.each([
    ["nobody", null],
    ["a person", PERSON_ID],
  ])(
    "is not possible for a job started by %s, which only waits for the record's lock",
    async (_who, actorUserId) => {
      expect(await runInJobScope(() => attempt(jobOf(actorUserId)))).toEqual({
        refused: expect.objectContaining({
          name: "DomainError",
          code: "workflows.transition-not-allowed",
        }),
        touched: ["$executeRaw"],
        locks: [invoiceLock],
      });
    },
  );

  it("needs the reason that the transition requires", async () => {
    expect(
      await attempt(owner, {}, withInvoiceApprove({ reason: "required" })),
    ).toEqual(refusal("workflows.reason-required"));
  });

  it("cannot start from another status", async () => {
    expect(await attempt(owner, { from: "draft" })).toEqual(
      refusal("workflows.transition-not-allowed"),
    );
  });
});

describe("an approval that goes on to the database", () => {
  it.each(["head", "finance", "decider"])(
    "is open to the role %s",
    async (role) => {
      expect(await attempt(member(role))).toEqual({
        refused: expect.objectContaining({
          message: "the database was reached",
        }),
        touched: ["$executeRaw", expect.any(String)],
        locks: [invoiceLock],
      });
    },
  );
});

describe("a transition without approvals in the same workflow", () => {
  it("is still open to a job", async () => {
    const { refused, locks } = await runInJobScope(() =>
      attempt(jobOf(null), { transition: "reject", reason: "Too old" }),
    );

    expect(refused).toMatchObject({ message: "the database was reached" });
    expect(locks).toEqual([invoiceLock]);
  });
});
