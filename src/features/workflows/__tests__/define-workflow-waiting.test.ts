import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("a definition must not load the database client");
});

interface LooseApprovals {
  covers: string[];
  needs: () => string[];
}

interface LooseTransition {
  from: string[];
  to: string;
  permission: string | null;
  labelKey: string;
  reason?: string;
  decision?: true;
  external?: true;
  afterDays?: number;
  approvals?: LooseApprovals;
}

interface LooseStatus {
  labelKey: string;
  badge: string;
  retired?: true;
  remindAfterDays?: number;
}

interface LooseDefinition {
  key: string;
  model: string;
  field: string;
  since?: string;
  initial: string;
  statuses: Record<string, LooseStatus>;
  transitions: Record<string, LooseTransition>;
}

let defineLoosely: (definition: LooseDefinition) => LooseDefinition;

beforeEach(async () => {
  vi.resetModules();
  const fresh = await import("../define-workflow");
  defineLoosely = fresh.defineWorkflow as unknown as typeof defineLoosely;
});

const status: LooseStatus = { labelKey: "status", badge: "outline" };

const submit: LooseTransition = {
  from: ["draft"],
  to: "submitted",
  permission: null,
  labelKey: "transition",
};

const approve: LooseTransition = {
  ...submit,
  from: ["submitted"],
  to: "approved",
};

const expire: LooseTransition = {
  ...submit,
  from: ["submitted"],
  to: "expired",
};

const reopen: LooseTransition = { ...submit, from: ["approved"], to: "draft" };

const approvals: LooseApprovals = {
  covers: ["amount"],
  needs: () => ["invoices.approve-department"],
};

const statuses: Record<string, LooseStatus> = {
  draft: status,
  submitted: status,
  approved: status,
  expired: status,
};

function definition(changes: Partial<LooseDefinition>): LooseDefinition {
  return {
    key: "invoices.invoice",
    model: "Invoice",
    field: "status",
    since: "statusSince",
    initial: "draft",
    statuses,
    transitions: { submit, approve, expire },
    ...changes,
  };
}

function definitionError(changes: Partial<LooseDefinition>): string {
  try {
    defineLoosely(definition(changes));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "accepted";
}

function withApprove(changes: Partial<LooseTransition>) {
  return {
    transitions: { submit, approve: { ...approve, ...changes }, expire },
  };
}

function withExpire(changes: Partial<LooseTransition>) {
  return {
    transitions: { submit, approve, expire: { ...expire, ...changes } },
  };
}

function withReminder(
  name: string,
  remindAfterDays: number,
  transitions: Record<string, LooseTransition>,
) {
  return {
    statuses: { ...statuses, [name]: { ...status, remindAfterDays } },
    transitions,
  };
}

const decided = { submit, approve: { ...approve, decision: true as const } };

describe("a workflow with since", () => {
  it("keeps the date field and every new part of the definition", () => {
    const workflow = defineLoosely(
      definition({
        statuses: { ...statuses, submitted: { ...status, remindAfterDays: 3 } },
        transitions: {
          submit,
          approve: { ...approve, approvals },
          expire: { ...expire, afterDays: 30 },
        },
      }),
    );

    expect(workflow.since).toBe("statusSince");
    expect(workflow.statuses.submitted?.remindAfterDays).toBe(3);
    expect(workflow.transitions.approve?.approvals?.covers).toEqual(["amount"]);
    expect(workflow.transitions.expire?.afterDays).toBe(30);
    expect(Object.isFrozen(workflow)).toBe(true);
  });

  it("does not need approvals, reminders or deadlines", () => {
    expect(definitionError({})).toBe("accepted");
  });
});

describe("a definition without since", () => {
  const since = undefined;

  it("is accepted when nothing in it needs the date", () => {
    expect(definitionError({ since })).toBe("accepted");
  });

  it.each([
    ["approvals", { approvals }],
    ["decision", { decision: true as const }],
    ["afterDays", { afterDays: 30 }],
  ])("is refused when a transition has %s", (_part, changes) => {
    expect(definitionError({ since, ...withApprove(changes) })).toBe(
      "workflow invoices.invoice: transition approve needs since",
    );
  });

  it("is refused when a status has remindAfterDays", () => {
    const transitions = { submit, approve };

    expect(
      definitionError({ since, ...withReminder("submitted", 3, transitions) }),
    ).toBe("workflow invoices.invoice: status submitted needs since");
  });
});

describe("a number of days", () => {
  const refused = [0, 1.5, -1, Number.NaN, Number.POSITIVE_INFINITY];

  it.each(refused)("cannot be %d in afterDays", (afterDays) => {
    expect(definitionError(withExpire({ afterDays }))).toBe(
      "workflow invoices.invoice: afterDays of expire must be a whole number of at least 1",
    );
  });

  it.each(refused)("cannot be %d in remindAfterDays", (days) => {
    expect(definitionError(withReminder("submitted", days, decided))).toBe(
      "workflow invoices.invoice: remindAfterDays of submitted must be a whole number of at least 1",
    );
  });

  it.each([1, 30])("can be %d", (days) => {
    expect(definitionError(withExpire({ afterDays: days }))).toBe("accepted");
    expect(definitionError(withReminder("submitted", days, decided))).toBe(
      "accepted",
    );
  });
});

describe("an automatic transition", () => {
  it.each([
    ["approvals", { approvals }],
    ["a required reason", { reason: "required" }],
  ])("cannot have %s", (_part, changes) => {
    expect(definitionError(withExpire({ afterDays: 30, ...changes }))).toBe(
      "workflow invoices.invoice: transition expire is automatic and cannot need approvals or a reason",
    );
  });

  it("cannot be a decision", () => {
    expect(definitionError(withExpire({ afterDays: 30, decision: true }))).toBe(
      "workflow invoices.invoice: transition expire is automatic and cannot be a decision",
    );
  });

  it("can have an optional reason", () => {
    expect(
      definitionError(withExpire({ afterDays: 30, reason: "optional" })),
    ).toBe("accepted");
  });
});

describe("an external transition", () => {
  const external = true as const;

  describe.each([
    ["with since", "statusSince"],
    ["without since", undefined],
  ])("in a workflow %s", (_what, since) => {
    it.each([
      ["permission", { permission: "organizations.manage-settings" }],
      ["approvals", { approvals }],
      ["afterDays", { afterDays: 30 }],
      ["decision", { decision: true as const }],
    ])("cannot have %s", (part, changes) => {
      expect(
        definitionError({ since, ...withApprove({ external, ...changes }) }),
      ).toBe(
        `workflow invoices.invoice: transition approve is external and cannot have ${part}`,
      );
    });

    it("can have a reason", () => {
      expect(
        definitionError({
          since,
          ...withApprove({ external, reason: "required" }),
        }),
      ).toBe("accepted");
    });
  });

  it("stays external in the workflow", () => {
    const { transitions } = defineLoosely(
      definition(withApprove({ external })),
    );

    expect(transitions.approve?.external).toBe(true);
    expect(transitions.submit?.external).toBeUndefined();
  });
});

describe("the fields that approvals cover", () => {
  it.each([
    ["status", ["status"]],
    ["statusSince", ["statusSince"]],
    ["status", ["amount", "status"]],
    ["statusSince", ["amount", "statusSince"]],
  ])("cannot contain %s in %j", (field, covers) => {
    expect(
      definitionError(withApprove({ approvals: { ...approvals, covers } })),
    ).toBe(`workflow invoices.invoice: approve cannot cover ${field}`);
  });

  it("are compared with the fields of this workflow, not with fixed names", () => {
    const covering = (covers: string[]) => ({
      field: "stage",
      since: "stageSince",
      ...withApprove({ approvals: { ...approvals, covers } }),
    });

    expect(definitionError(covering(["stage"]))).toBe(
      "workflow invoices.invoice: approve cannot cover stage",
    );
    expect(definitionError(covering(["stageSince"]))).toBe(
      "workflow invoices.invoice: approve cannot cover stageSince",
    );
    expect(definitionError(covering(["status", "statusSince"]))).toBe(
      "accepted",
    );
  });

  it("can be an empty list", () => {
    expect(
      definitionError(withApprove({ approvals: { ...approvals, covers: [] } })),
    ).toBe("accepted");
  });
});

describe("a reminder", () => {
  const NOBODY_DECIDES =
    "workflow invoices.invoice: nobody decides in status approved, so remindAfterDays has no effect";

  it.each([
    ["has no transition", decided],
    ["is left without a decision", { ...decided, reopen }],
    [
      "is left only automatically",
      { ...decided, reopen: { ...reopen, afterDays: 30 } },
    ],
    [
      "is left only by a person from outside",
      { ...decided, reopen: { ...reopen, external: true as const } },
    ],
  ])("is refused in a status that %s", (_what, transitions) => {
    expect(definitionError(withReminder("approved", 3, transitions))).toBe(
      NOBODY_DECIDES,
    );
  });

  it.each([
    ["a decision", { decision: true as const }],
    ["approvals", { approvals }],
  ])("is accepted in a status that is left with %s", (_what, changes) => {
    expect(
      definitionError(
        withReminder("approved", 3, {
          submit,
          approve,
          reopen: { ...reopen, ...changes },
        }),
      ),
    ).toBe("accepted");
  });

  it("is accepted when one of several transitions decides", () => {
    expect(
      definitionError(withReminder("submitted", 3, { ...decided, expire })),
    ).toBe("accepted");
  });
});

describe("a definition with several problems", () => {
  const nowhere = { from: [] };
  const coversStatus = { approvals: { ...approvals, covers: ["status"] } };

  it("names a missing since before the direction of the transition", () => {
    expect(
      definitionError({
        since: undefined,
        ...withExpire({ ...nowhere, afterDays: 0 }),
      }),
    ).toBe("workflow invoices.invoice: transition expire needs since");
  });

  it.each([
    [
      "the direction before the days",
      { ...nowhere, afterDays: 0 },
      "transition expire needs at least one status in from",
    ],
    [
      "the days before the approvals of an automatic transition",
      { afterDays: 0, approvals },
      "afterDays of expire must be a whole number of at least 1",
    ],
    [
      "the approvals of an automatic transition before the covered fields",
      { afterDays: 30, ...coversStatus },
      "transition expire is automatic and cannot need approvals or a reason",
    ],
    [
      "the approvals of an automatic transition before the decision",
      { afterDays: 30, approvals, decision: true as const },
      "transition expire is automatic and cannot need approvals or a reason",
    ],
    [
      "the first forbidden field that is covered",
      { approvals: { ...approvals, covers: ["statusSince", "status"] } },
      "expire cannot cover statusSince",
    ],
  ])("names %s", (_what, changes, problem) => {
    expect(definitionError(withExpire(changes))).toBe(
      `workflow invoices.invoice: ${problem}`,
    );
  });

  it("names a transition before a status", () => {
    expect(
      definitionError(
        withReminder("submitted", 0, {
          ...decided,
          expire: { ...expire, afterDays: 0 },
        }),
      ),
    ).toBe(
      "workflow invoices.invoice: afterDays of expire must be a whole number of at least 1",
    );
  });

  it("names a missing since of a status before its days", () => {
    expect(
      definitionError({
        since: undefined,
        ...withReminder("submitted", 0, { submit, approve }),
      }),
    ).toBe("workflow invoices.invoice: status submitted needs since");
  });

  it("names the days of a reminder before the missing decision", () => {
    expect(definitionError(withReminder("approved", 0, decided))).toBe(
      "workflow invoices.invoice: remindAfterDays of approved must be a whole number of at least 1",
    );
  });

  it("names a retired initial status before the transitions", () => {
    expect(
      definitionError({
        statuses: { ...statuses, draft: { ...status, retired: true } },
        ...withExpire({ afterDays: 0 }),
      }),
    ).toBe("workflow invoices.invoice: retired status draft cannot be initial");
  });
});
