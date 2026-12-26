import { describe, expectTypeOf, it } from "vitest";
import {
  defineWorkflow,
  type WorkflowBadge,
  type WorkflowModel,
} from "../define-workflow";

const statuses = {
  draft: { labelKey: "status-draft", badge: "secondary" },
  submitted: { labelKey: "status-submitted", badge: "info" },
} as const;

const submit = {
  from: ["draft"],
  to: "submitted",
  permission: "organizations.manage-settings",
  labelKey: "transition-submit",
} as const;

const accepted = {
  key: "requests.request",
  model: "Invitation",
  field: "status",
  initial: "draft",
  statuses,
  transitions: { submit },
} as const;

const unknownInitial = { ...accepted, initial: "nope" } as const;

const unknownFrom = {
  ...accepted,
  transitions: { submit: { ...submit, from: ["draft", "nope"] } },
} as const;

const unknownTo = {
  ...accepted,
  transitions: { submit: { ...submit, to: "nope" } },
} as const;

const unknownPermission = {
  ...accepted,
  transitions: {
    submit: { ...submit, permission: "organizations.nope" },
  },
} as const;

const openToEveryone = {
  ...accepted,
  transitions: { submit: { ...submit, permission: null } },
} as const;

const noPermission = {
  ...accepted,
  transitions: {
    submit: {
      from: ["draft"],
      to: "submitted",
      labelKey: "transition-submit",
    },
  },
} as const;

const unknownBadge = {
  ...accepted,
  statuses: {
    ...statuses,
    draft: { labelKey: "status-draft", badge: "ghost" },
  },
} as const;

const withoutOrganization = {
  ...accepted,
  model: "User",
  field: "email",
} as const;

const numberField = {
  ...accepted,
  model: "ApiCallLog",
  field: "status",
} as const;

const dateField = { ...accepted, field: "createdAt" } as const;

const idField = { ...accepted, field: "id" } as const;

const organizationField = { ...accepted, field: "organizationId" } as const;

const requiredColumn = {
  ...accepted,
  model: "ApiCallLog",
  field: "outcome",
} as const;

const nullableColumn = { ...requiredColumn, field: "reason" } as const;

const roleOfInvitation = { ...accepted, field: "role" } as const;

const roleOfMember = {
  ...accepted,
  model: "Member",
  field: "role",
} as const;

const historyOfWorkflows = {
  ...accepted,
  model: "StatusChange",
  field: "toStatus",
} as const;

const unknownField = { ...accepted, field: "nope" } as const;

describe("what defineWorkflow accepts at compile time", () => {
  it("accepts declared statuses and a declared permission", () => {
    expectTypeOf(() => defineWorkflow(accepted)).toBeFunction();
  });

  it("accepts null for everyone who can open the module", () => {
    expectTypeOf(() => defineWorkflow(openToEveryone)).toBeFunction();
  });

  it("refuses an unknown status in initial", () => {
    expectTypeOf(() =>
      // @ts-expect-error nope is not a declared status
      defineWorkflow(unknownInitial),
    ).toBeFunction();
  });

  it("refuses an unknown status in from", () => {
    expectTypeOf(() =>
      // @ts-expect-error nope is not a declared status
      defineWorkflow(unknownFrom),
    ).toBeFunction();
  });

  it("refuses an unknown status in to", () => {
    expectTypeOf(() =>
      // @ts-expect-error nope is not a declared status
      defineWorkflow(unknownTo),
    ).toBeFunction();
  });

  it("refuses a permission that no module declares", () => {
    expectTypeOf(() =>
      // @ts-expect-error organizations.nope is not a PermissionKey
      defineWorkflow(unknownPermission),
    ).toBeFunction();
  });

  it("refuses a transition without a permission", () => {
    expectTypeOf(() =>
      // @ts-expect-error a forgotten permission would open the transition to everybody
      defineWorkflow(noPermission),
    ).toBeFunction();
  });

  it("refuses a badge that is not one of the eight", () => {
    expectTypeOf(() =>
      // @ts-expect-error ghost is a variant of the badge, but not a status badge
      defineWorkflow(unknownBadge),
    ).toBeFunction();
  });

  it("refuses a model that does not belong to an organization", () => {
    expectTypeOf(() =>
      // @ts-expect-error User has no organizationId
      defineWorkflow(withoutOrganization),
    ).toBeFunction();
    expectTypeOf<"Invitation">().toExtend<WorkflowModel>();
    expectTypeOf<"User">().not.toExtend<WorkflowModel>();
  });

  it("refuses the role of a member and of an invitation, which would bypass the role rules", () => {
    expectTypeOf(() =>
      // @ts-expect-error a transition would change the role of a member
      defineWorkflow(roleOfMember),
    ).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error a transition would change the invited role
      defineWorkflow(roleOfInvitation),
    ).toBeFunction();
    expectTypeOf<"Member">().not.toExtend<WorkflowModel>();
  });

  it("refuses the history of the workflows", () => {
    expectTypeOf(() =>
      // @ts-expect-error a transition would rewrite the history
      defineWorkflow(historyOfWorkflows),
    ).toBeFunction();
    expectTypeOf<"StatusChange">().not.toExtend<WorkflowModel>();
  });

  it("refuses a field that is a number, a date or missing", () => {
    expectTypeOf(() =>
      // @ts-expect-error the status of ApiCallLog is a number
      defineWorkflow(numberField),
    ).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error createdAt is a date
      defineWorkflow(dateField),
    ).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error Invitation has no field nope
      defineWorkflow(unknownField),
    ).toBeFunction();
  });

  it("refuses the id and the organization of the record as the status", () => {
    expectTypeOf(() =>
      // @ts-expect-error a transition would give the record another id
      defineWorkflow(idField),
    ).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error a transition would move the record to another organization
      defineWorkflow(organizationField),
    ).toBeFunction();
  });

  it("refuses a column that can be empty, and accepts a required one of the same model", () => {
    expectTypeOf(() => defineWorkflow(requiredColumn)).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error reason can be null, so a record could have no status
      defineWorkflow(nullableColumn),
    ).toBeFunction();
  });

  it("gives refuse the record of the model and the person, who is null in a job", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...accepted,
        transitions: {
          submit: {
            ...submit,
            refuse: (record, { userId }) => {
              expectTypeOf(record.inviterId).toEqualTypeOf<string>();
              expectTypeOf(record.expiresAt).toEqualTypeOf<Date | null>();
              expectTypeOf(userId).toEqualTypeOf<string | null>();
              return null;
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("gives onTransition a transaction, the change and who made it", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...accepted,
        transitions: {
          submit: {
            ...submit,
            onTransition: async (tx, change, actor) => {
              expectTypeOf(change.recordId).toEqualTypeOf<string>();
              expectTypeOf(change.statusChangeId).toEqualTypeOf<string>();
              expectTypeOf(actor.organizationId).toEqualTypeOf<string>();
              expectTypeOf(actor.actorUserId).toEqualTypeOf<string | null>();
              await tx.invitation.count();
            },
          },
        },
      }),
    ).toBeFunction();
  });

  it("names exactly eight badges", () => {
    expectTypeOf<WorkflowBadge>().toEqualTypeOf<
      | "secondary"
      | "info"
      | "warning"
      | "success"
      | "destructive"
      | "outline"
      | "violet"
      | "cyan"
    >();
  });
});
