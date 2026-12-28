import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: {
      approver: {
        base: "member",
        label: { en: "Approver", pl: "Akceptujący" },
        permissions: ["organizations.manage-settings"],
      },
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowy" },
        permissions: ["organizations.view-members"],
      },
    },
  },
}));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { applyTransition } from "../../api";
import type { TransitionInput } from "../../contracts/transition.schemas";
import {
  defineWorkflow,
  type Workflow,
  type WorkflowTransaction,
} from "../../define-workflow";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";
const RECORD_ID = "01a27925-0900-7000-8000-000000000001";
const SUPPORT_ID = "01a27925-0900-7000-8000-0000000000ff";

const anna: OrgContext = {
  userId: "01a27925-0900-7000-8000-0000000000a1",
  organizationId: ORGANIZATION_ID,
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

const basia: OrgContext = {
  ...anna,
  userId: "01a27925-0900-7000-8000-0000000000b1",
  orgRole: "member",
  memberRole: "member",
};

const job = {
  ...createTestJobContext({
    organizationId: ORGANIZATION_ID,
    actorUserId: "01a27925-0900-7000-8000-0000000000b1",
  }),
  organizationId: ORGANIZATION_ID,
};

const guardedWorkflow = defineWorkflow({
  key: "requests.guarded",
  model: "Invitation",
  field: "status",
  initial: "submitted",
  statuses: {
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
  },
  transitions: {
    release: {
      from: ["submitted"],
      to: "approved",
      permission: "organizations.manage-settings",
      labelKey: "transition-release",
      reason: "required",
      blockedWhenImpersonating: true,
    },
    comment: {
      from: ["submitted"],
      to: "approved",
      permission: null,
      labelKey: "transition-comment",
      reason: "optional",
    },
  },
});

function attempt(
  workflow: Workflow,
  actor: Parameters<typeof applyTransition>[2],
  input: Omit<TransitionInput, "recordId">,
) {
  const start = () => attemptHere(workflow, actor, input);
  return actor === job ? runInJobScope(start) : start();
}

async function attemptHere(
  workflow: Workflow,
  actor: Parameters<typeof applyTransition>[2],
  input: Omit<TransitionInput, "recordId">,
) {
  const touched: string[] = [];
  const database = new Proxy(
    {},
    {
      get(_target, name) {
        touched.push(String(name));
        throw new Error("the database was reached");
      },
    },
  ) as WorkflowTransaction;
  const refused: unknown = await applyTransition(database, workflow, actor, {
    recordId: RECORD_ID,
    ...input,
  }).catch((error: unknown) => error);
  return { refused, touched };
}

function refusal(code: string) {
  return {
    refused: expect.objectContaining({
      name: "DomainError",
      message: code,
      code,
    }),
    touched: [],
  };
}

const REACHED = {
  refused: expect.objectContaining({ message: "the database was reached" }),
  touched: [expect.any(String)],
};

const impersonated = { impersonatedBy: SUPPORT_ID };

describe("a transition that is refused before the first query", () => {
  it.each(["nope", "", "constructor", "toString", "__proto__", "Approve"])(
    "does not know the transition %j",
    async (transition) => {
      expect(
        await attempt(requestWorkflow, anna, { transition, from: "submitted" }),
      ).toEqual(refusal("workflows.transition-not-allowed"));
    },
  );

  test.prop([
    fc
      .oneof(
        fc.string(),
        fc.constantFrom(...Object.getOwnPropertyNames(Object.prototype)),
      )
      .filter((name) => !["submit", "approve", "cancel"].includes(name)),
  ])("knows only the declared transitions", async (transition) => {
    expect(
      await attempt(requestWorkflow, anna, { transition, from: "submitted" }),
    ).toEqual(refusal("workflows.transition-not-allowed"));
  });

  it("is denied to a member without the permission", async () => {
    expect(
      await attempt(requestWorkflow, basia, {
        transition: "approve",
        from: "submitted",
      }),
    ).toEqual(refusal("core.denied"));
  });

  it("is denied to a project role that grants another permission", async () => {
    expect(
      await attempt(
        requestWorkflow,
        { ...basia, memberRole: "accountant" },
        { transition: "approve", from: "submitted" },
      ),
    ).toEqual(refusal("core.denied"));
  });

  it("is blocked for an impersonated session", async () => {
    expect(
      await attempt(
        guardedWorkflow,
        { ...anna, ...impersonated },
        { transition: "release", from: "submitted", reason: "Checked" },
      ),
    ).toEqual(refusal("core.impersonation-blocked"));
  });

  it.each([undefined, "", "   ", "\n\t "])(
    "needs a reason and does not take %j",
    async (reason) => {
      expect(
        await attempt(requestWorkflow, anna, {
          transition: "cancel",
          from: "draft",
          reason,
        }),
      ).toEqual(refusal("workflows.reason-required"));
    },
  );

  it.each(["draft", "approved", "cancelled", "nope", "", "constructor"])(
    "cannot approve from %j",
    async (from) => {
      expect(
        await attempt(requestWorkflow, anna, { transition: "approve", from }),
      ).toEqual(refusal("workflows.transition-not-allowed"));
    },
  );

  it.each(["", "   "])(
    "needs a reason also in a job, not %j",
    async (reason) => {
      expect(
        await attempt(requestWorkflow, job, {
          transition: "cancel",
          from: "draft",
          reason,
        }),
      ).toEqual(refusal("workflows.reason-required"));
    },
  );

  it.each([
    ["approve", "draft"],
    ["nope", "draft"],
    ["__proto__", "draft"],
  ])("does not let a job %s from %s", async (transition, from) => {
    expect(await attempt(requestWorkflow, job, { transition, from })).toEqual(
      refusal("workflows.transition-not-allowed"),
    );
  });
});

const RULED = [
  ["required", "release"],
  ["optional", "comment"],
] as const;

describe("the reason of a transition, with the rules of the archive", () => {
  it.each([
    "\u200b",
    "\u200b\u2060",
    " \u200b ",
    "\u200b\n\u2060",
    "\u00ad",
    "\u3164",
    "\u0007",
    " ".repeat(1001),
    "\u200b".repeat(1001),
  ])("is missing when it is only %j", async (reason) => {
    const input = { from: "submitted", reason };

    expect(
      await attempt(guardedWorkflow, anna, { ...input, transition: "release" }),
    ).toEqual(refusal("workflows.reason-required"));
    expect(
      await attempt(guardedWorkflow, anna, { ...input, transition: "comment" }),
    ).toEqual(REACHED);
  });

  it.each(RULED)(
    "has at most 1,000 characters without the spaces around it when it is %s",
    async (_rule, transition) => {
      const withReason = (reason: string) =>
        attempt(guardedWorkflow, anna, {
          transition,
          from: "submitted",
          reason,
        });
      const tooLong = refusal("workflows.reason-too-long");

      expect(await withReason("x".repeat(1000))).toEqual(REACHED);
      expect(await withReason(` ${"x".repeat(1000)} `)).toEqual(REACHED);
      expect(await withReason("x".repeat(1001))).toEqual(tooLong);
      expect(await withReason(` ${"x".repeat(1001)} `)).toEqual(tooLong);
      expect(await withReason("\u{1f600}".repeat(500))).toEqual(REACHED);
      expect(await withReason("\u{1f600}".repeat(501))).toEqual(tooLong);
    },
  );

  it.each(RULED)(
    "is refused when it is %s and Postgres cannot store it",
    async (_rule, transition) => {
      const withReason = (reason: string) =>
        attempt(guardedWorkflow, anna, {
          transition,
          from: "submitted",
          reason,
        });
      const invalid = refusal("core.invalid-input");

      expect(await withReason("a\u0000b")).toEqual(invalid);
      expect(await withReason("x\ud800")).toEqual(invalid);
      expect(await withReason("\ude00x")).toEqual(invalid);
      expect(await withReason("Sold \u{1f600}")).toEqual(REACHED);
    },
  );

  it.each([
    ["x".repeat(1001), "workflows.reason-too-long"],
    ["a\u0000b", "core.invalid-input"],
  ])("follows the same rules in a job (case %#)", async (reason, code) => {
    expect(
      await attempt(guardedWorkflow, job, {
        transition: "release",
        from: "submitted",
        reason,
      }),
    ).toEqual(refusal(code));
  });

  it.each(["x".repeat(1001), "a\u0000b", "x\ud800"])(
    "is ignored when the transition has none (case %#)",
    async (reason) => {
      expect(
        await attempt(requestWorkflow, anna, {
          transition: "approve",
          from: "submitted",
          reason,
        }),
      ).toEqual(REACHED);
    },
  );
});

describe("the context of a job outside a job", () => {
  it("is refused before the first query", async () => {
    const { refused, touched } = await attemptHere(requestWorkflow, job, {
      transition: "approve",
      from: "submitted",
    });

    expect(refused).toMatchObject({
      name: "Error",
      message: expect.stringMatching(/applyTransition.*only inside a job/),
    });
    expect(touched).toEqual([]);
  });
});

describe("the order of the refusals", () => {
  it.each([
    [
      "an unknown transition comes before the permission",
      basia,
      { transition: "nope", from: "submitted" },
      "workflows.transition-not-allowed",
    ],
    [
      "the permission comes before the impersonation, the reason and the status",
      { ...basia, ...impersonated },
      { transition: "release", from: "approved" },
      "core.denied",
    ],
    [
      "the impersonation comes before the reason and the status",
      { ...anna, ...impersonated },
      { transition: "release", from: "approved" },
      "core.impersonation-blocked",
    ],
    [
      "the reason comes before the status",
      anna,
      { transition: "release", from: "approved" },
      "workflows.reason-required",
    ],
    [
      "the permission comes before the length of the reason",
      basia,
      { transition: "release", from: "submitted", reason: "x".repeat(1001) },
      "core.denied",
    ],
    [
      "the length of the reason comes before the status",
      anna,
      { transition: "release", from: "approved", reason: "x".repeat(1001) },
      "workflows.reason-too-long",
    ],
    [
      "the status comes last",
      anna,
      { transition: "release", from: "approved", reason: "Checked" },
      "workflows.transition-not-allowed",
    ],
  ])("%s", async (_rule, actor, input, code) => {
    expect(await attempt(guardedWorkflow, actor, input)).toEqual(refusal(code));
  });
});

describe("a transition that goes on to the database", () => {
  it.each([
    [
      "an owner who approves",
      requestWorkflow,
      anna,
      { transition: "approve", from: "submitted" },
    ],
    [
      "an organization admin who approves",
      requestWorkflow,
      { ...basia, orgRole: "admin", memberRole: "admin" },
      { transition: "approve", from: "submitted" },
    ],
    [
      "a project role with the permission",
      requestWorkflow,
      { ...basia, memberRole: "approver" },
      { transition: "approve", from: "submitted" },
    ],
    [
      "a member, when the transition has the permission null",
      requestWorkflow,
      basia,
      { transition: "submit", from: "draft" },
    ],
    [
      "a cancellation with a reason",
      requestWorkflow,
      anna,
      { transition: "cancel", from: "approved", reason: "Duplicate" },
    ],
    [
      "an optional reason that is missing",
      guardedWorkflow,
      anna,
      { transition: "comment", from: "submitted" },
    ],
    [
      "an impersonated session, when the transition does not block it",
      requestWorkflow,
      { ...anna, ...impersonated },
      { transition: "approve", from: "submitted" },
    ],
    [
      "the owner of a session that is not impersonated, when the transition blocks others",
      guardedWorkflow,
      anna,
      { transition: "release", from: "submitted", reason: "Checked" },
    ],
    [
      "a job, which has no permissions",
      requestWorkflow,
      job,
      { transition: "approve", from: "submitted" },
    ],
  ] satisfies [
    string,
    Workflow,
    Parameters<typeof applyTransition>[2],
    Omit<TransitionInput, "recordId">,
  ][])("is open to %s", async (_who, workflow, actor, input) => {
    expect(await attempt(workflow, actor, input)).toEqual(REACHED);
  });
});
