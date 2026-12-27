import { describe, expectTypeOf, it } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { prisma } from "@/shared/lib/prisma";
import type * as workflowsApi from "../api";
import {
  defineWorkflow,
  type Workflow,
  type WorkflowTransaction,
} from "../define-workflow";

type Api = typeof workflowsApi;

const status = { labelKey: "status", badge: "outline" } as const;

const submit = {
  from: ["draft"],
  to: "submitted",
  permission: null,
  labelKey: "transition-submit",
} as const;

const invitation = {
  key: "requests.sample",
  model: "Invitation",
  field: "status",
  initial: "draft",
  statuses: { draft: status, submitted: status },
  transitions: { submit },
} as const;

const setup = {
  ...invitation,
  model: "OrganizationModuleSetup",
  field: "moduleVersion",
  since: "finishedAt",
} as const;

const callLog = {
  ...invitation,
  model: "ApiCallLog",
  field: "outcome",
} as const;

const sinceCreated = { ...invitation, since: "createdAt" } as const;
const sinceNullable = { ...invitation, since: "expiresAt" } as const;
const sinceText = { ...setup, since: "moduleKey" } as const;
const sinceNumber = { ...callLog, since: "status" } as const;
const sinceUnknown = { ...setup, since: "finishedAtt" } as const;

describe("the since field at compile time", () => {
  it("can be a required date, or left out", () => {
    expectTypeOf(() => defineWorkflow(setup)).toBeFunction();
    expectTypeOf(() => defineWorkflow(invitation)).toBeFunction();
  });

  it("cannot be createdAt, which never changes", () => {
    expectTypeOf(() =>
      // @ts-expect-error createdAt is the date of the record, not of its status
      defineWorkflow(sinceCreated),
    ).toBeFunction();
  });

  it("cannot be a date that can be empty", () => {
    expectTypeOf(() =>
      // @ts-expect-error expiresAt can be null
      defineWorkflow(sinceNullable),
    ).toBeFunction();
  });

  it("cannot be a text, a number or a missing field", () => {
    expectTypeOf(() =>
      // @ts-expect-error moduleKey is a text
      defineWorkflow(sinceText),
    ).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error the status of ApiCallLog is a number
      defineWorkflow(sinceNumber),
    ).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error the model has no field finishedAtt
      defineWorkflow(sinceUnknown),
    ).toBeFunction();
  });
});

describe("the approvals of a transition at compile time", () => {
  it("name fields of the model and declared permissions", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...setup,
        transitions: {
          submit: {
            ...submit,
            approvals: {
              covers: ["moduleKey"],
              needs: (record) => {
                expectTypeOf(record.moduleKey).toEqualTypeOf<string>();
                expectTypeOf(record.finishedAt).toEqualTypeOf<Date>();
                return [
                  "organizations.manage-settings",
                  "organizations.view-members",
                ];
              },
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("can cover nothing, but have to say it", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...setup,
        transitions: {
          submit: { ...submit, approvals: { covers: [], needs: () => [] } },
        },
      }),
    ).toBeFunction();
    expectTypeOf(() =>
      defineWorkflow({
        ...setup,
        transitions: {
          submit: {
            ...submit,
            // @ts-expect-error a forgotten list would let people change an approved record
            approvals: { needs: () => [] },
          },
        },
      }),
    ).toBeFunction();
  });

  it("cannot cover a field that the model does not have", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...setup,
        transitions: {
          submit: {
            ...submit,
            approvals: {
              // @ts-expect-error the model has no field modulKey
              covers: ["modulKey"],
              needs: () => [],
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("cannot cover the id or the organization", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...setup,
        transitions: {
          submit: {
            ...submit,
            approvals: {
              // @ts-expect-error the id of a record never changes
              covers: ["id"],
              needs: () => [],
            },
          },
        },
      }),
    ).toBeFunction();
    expectTypeOf(() =>
      defineWorkflow({
        ...setup,
        transitions: {
          submit: {
            ...submit,
            approvals: {
              // @ts-expect-error a record never moves to another organization
              covers: ["organizationId"],
              needs: () => [],
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("cannot need a permission that no module declares", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...setup,
        transitions: {
          submit: {
            ...submit,
            approvals: {
              covers: [],
              // @ts-expect-error organizations.nope is not a PermissionKey
              needs: () => ["organizations.nope"],
            },
          },
        },
      }),
    ).toBeFunction();
  });
});

describe("a workflow with every new part at compile time", () => {
  it("is still a Workflow that the server API takes", () => {
    const full = () =>
      defineWorkflow({
        ...setup,
        statuses: {
          draft: { ...status, remindAfterDays: 3 },
          submitted: status,
        },
        transitions: {
          submit: {
            ...submit,
            approvals: { covers: ["moduleKey"], needs: () => [] },
          },
          discard: { ...submit, decision: true },
          expire: { ...submit, afterDays: 30 },
        },
      });

    expectTypeOf(full).returns.toExtend<Workflow>();
  });
});

describe("restartWaiting at compile time", () => {
  it("takes a transaction, a workflow, a person or a job, and a record with its status", () => {
    type Parameters_ = Parameters<Api["restartWaiting"]>;
    expectTypeOf<Parameters_[0]>().toEqualTypeOf<WorkflowTransaction>();
    expectTypeOf<Workflow>().toExtend<Parameters_[1]>();
    expectTypeOf<OrgContext>().toExtend<Parameters_[2]>();
    expectTypeOf<OrganizationJobContext>().toExtend<Parameters_[2]>();
    expectTypeOf<Parameters_[3]>().branded.toEqualTypeOf<{
      recordId: string;
      from: string;
    }>();
    expectTypeOf<ReturnType<Api["restartWaiting"]>>().toEqualTypeOf<
      Promise<void>
    >();
  });

  it("does not take the root client", () => {
    expectTypeOf<typeof prisma>().not.toExtend<
      Parameters<Api["restartWaiting"]>[0]
    >();
  });
});
