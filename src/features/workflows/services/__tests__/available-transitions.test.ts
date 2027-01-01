import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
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
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});

import type { Invitation } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { paymentWorkflow } from "../../__tests__/payment-workflow-fixture";
import { requestLocale } from "../../__tests__/request-intl-fixture";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import type { WorkflowTransition } from "../../define-workflow";
import { availableTransitions } from "../../server";

const ANNA_ID = "01a27925-0900-7000-8000-0000000000a1";
const BASIA_ID = "01a27925-0900-7000-8000-0000000000b1";
const SUPPORT_ID = "01a27925-0900-7000-8000-0000000000ff";
const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";
const OTHER_ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000b";

const anna: OrgContext = {
  userId: ANNA_ID,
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
  userId: BASIA_ID,
  orgRole: "member",
  memberRole: "member",
};

const submitted: Invitation = {
  id: "01a27925-0900-7000-8000-000000000001",
  organizationId: ORGANIZATION_ID,
  email: "request@example.com",
  role: "member",
  status: "submitted",
  expiresAt: null,
  createdAt: new Date("2027-01-05T15:00:00.000Z"),
  inviterId: BASIA_ID,
};

type Approve = WorkflowTransition<
  "Invitation",
  keyof typeof requestWorkflow.statuses
>;

function withApprove(overrides: Partial<Approve>): typeof requestWorkflow {
  const { transitions } = requestWorkflow;
  return {
    ...requestWorkflow,
    transitions: {
      ...transitions,
      approve: { ...transitions.approve, ...overrides },
    },
  };
}

async function names(
  context: OrgContext,
  record: Partial<Invitation> = {},
  workflow = requestWorkflow,
): Promise<string[]> {
  const views = await availableTransitions(workflow, context, {
    ...submitted,
    ...record,
  });
  return views.map(({ name }) => name);
}

beforeEach(() => {
  requestLocale.value = "en";
});

describe("the view of a transition", () => {
  it("has only a name, the next status, a label, the reason rule and the destructive flag", async () => {
    expect(
      await availableTransitions(requestWorkflow, anna, submitted),
    ).toStrictEqual([
      {
        name: "approve",
        to: "approved",
        label: "Approve",
        reason: null,
        destructive: false,
      },
      {
        name: "cancel",
        to: "cancelled",
        label: "Cancel",
        reason: "required",
        destructive: true,
      },
    ]);
  });

  it("follows the language of each request", async () => {
    requestLocale.value = "pl";
    const polish = await availableTransitions(requestWorkflow, anna, submitted);
    requestLocale.value = "en";
    const english = await availableTransitions(
      requestWorkflow,
      anna,
      submitted,
    );

    expect(polish.map(({ label }) => label)).toEqual(["Zatwierdź", "Anuluj"]);
    expect(english.map(({ label }) => label)).toEqual(["Approve", "Cancel"]);
  });

  it("shows an optional reason and a label from a group of messages", async () => {
    expect(
      await availableTransitions(paymentWorkflow, basia, submitted),
    ).toStrictEqual([
      {
        name: "pay",
        to: "approved",
        label: "Pay",
        reason: "optional",
        destructive: false,
      },
    ]);
  });
});

describe("the transitions of a record", () => {
  it("are in the order of the definition", async () => {
    expect(await names(anna, { status: "draft" })).toEqual([
      "submit",
      "cancel",
    ]);
    expect(await names(anna)).toEqual(["approve", "cancel"]);
  });

  it("leave out the approval of an own request", async () => {
    expect(await names(anna, { inviterId: ANNA_ID })).toEqual(["cancel"]);
  });

  it("leave out a transition that is refused with an empty code", async () => {
    expect(await names(anna, {}, withApprove({ refuse: () => "" }))).toEqual([
      "cancel",
    ]);
  });

  it("are decided on the whole record", async () => {
    const workflow = withApprove({
      refuse: ({ email }) =>
        email === "blocked@example.com" ? "requests.blocked" : null,
    });

    expect(
      await names(anna, { email: "blocked@example.com" }, workflow),
    ).toEqual(["cancel"]);
    expect(await names(anna, {}, workflow)).toEqual(["approve", "cancel"]);
  });

  it("do not ask refuse about a status that the transition does not start from", async () => {
    const workflow = withApprove({
      refuse: ({ status }) => {
        if (status !== "submitted") {
          throw new Error(`asked about ${status}`);
        }
        return null;
      },
    });

    expect(await names(anna, { status: "draft" }, workflow)).toEqual([
      "submit",
      "cancel",
    ]);
  });

  it("start also from a retired status", async () => {
    const views = await availableTransitions(paymentWorkflow, basia, {
      ...submitted,
      status: "paid",
    });

    expect(views.map(({ name }) => name)).toEqual(["pay"]);
  });

  it.each(["cancelled", "old", "", "constructor", "toString", "__proto__"])(
    "are empty for the status %j",
    async (status) => {
      expect(await names(anna, { status })).toEqual([]);
    },
  );

  it("are empty for a record of another organization", async () => {
    expect(
      await names(anna, { organizationId: OTHER_ORGANIZATION_ID }),
    ).toEqual([]);
  });
});

describe("the permission of a transition", () => {
  it("is missing for a member, who sees only what is open to everyone", async () => {
    expect(await names(basia, { inviterId: ANNA_ID })).toEqual([]);
    expect(await names(basia, { status: "draft" })).toEqual(["submit"]);
  });

  it.each([
    ["an organization admin", { orgRole: "admin", memberRole: "admin" }],
    ["a project role that grants it", { memberRole: "approver" }],
    [
      "a superadmin in service mode",
      {
        orgRole: "owner",
        memberRole: "owner",
        userRole: "superadmin",
        serviceMode: true,
      },
    ],
  ] satisfies [string, Partial<OrgContext>][])(
    "is given to %s",
    async (_who, overrides) => {
      expect(
        await names({ ...basia, ...overrides }, { inviterId: ANNA_ID }),
      ).toEqual(["approve", "cancel"]);
    },
  );

  it("is not given by a project role that grants another one", async () => {
    expect(
      await names(
        { ...basia, memberRole: "accountant" },
        { inviterId: ANNA_ID },
      ),
    ).toEqual([]);
  });
});

describe("a transition for a person from outside", () => {
  const external = withApprove({ permission: null, external: true });

  it.each([
    ["an owner", {}],
    [
      "a superadmin in service mode",
      { userRole: "superadmin", serviceMode: true },
    ],
    ["an impersonated owner", { impersonatedBy: SUPPORT_ID }],
  ] satisfies [string, Partial<OrgContext>][])(
    "is not offered to %s, who sees the other ones",
    async (_who, overrides) => {
      expect(await names({ ...anna, ...overrides }, {}, external)).toEqual([
        "cancel",
      ]);
    },
  );

  it("is not offered to a member", async () => {
    expect(await names(basia, { inviterId: ANNA_ID }, external)).toEqual([]);
  });
});

describe("an impersonated session", () => {
  const blocked = withApprove({ blockedWhenImpersonating: true });

  it("does not see a transition that is blocked for it", async () => {
    expect(
      await names({ ...anna, impersonatedBy: SUPPORT_ID }, {}, blocked),
    ).toEqual(["cancel"]);
  });

  it("sees the transitions that are not blocked", async () => {
    expect(await names({ ...anna, impersonatedBy: SUPPORT_ID })).toEqual([
      "approve",
      "cancel",
    ]);
  });

  it("is the only one that is blocked", async () => {
    expect(await names(anna, {}, blocked)).toEqual(["approve", "cancel"]);
    expect(await names({ ...anna, serviceMode: true }, {}, blocked)).toEqual([
      "approve",
      "cancel",
    ]);
  });
});
