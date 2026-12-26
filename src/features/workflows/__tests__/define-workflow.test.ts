import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("a definition must not load the database client");
});

vi.mock("@/generated/prisma/client", () => {
  throw new Error("a definition must not load the generated client");
});

interface LooseTransition {
  from: string[];
  to: string;
  permission: string | null;
  labelKey: string;
}

interface LooseDefinition {
  key: string;
  model: string;
  field: string;
  initial: string;
  statuses: Record<string, { labelKey: string; badge: string; retired?: true }>;
  transitions: Record<string, LooseTransition>;
}

interface LooseWorkflow extends LooseDefinition {
  module: string;
}

const NAMES_MESSAGE =
  "workflow requests.request: use letters, digits, - and _ in names, up to 64 characters";

let defineLoosely: (definition: LooseDefinition) => LooseWorkflow;

beforeEach(async () => {
  vi.resetModules();
  const fresh = await import("../define-workflow");
  defineLoosely = fresh.defineWorkflow as unknown as typeof defineLoosely;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const status = { labelKey: "status", badge: "outline" };
const retired = { ...status, retired: true } as const;

function transition(from: string[], to: string): LooseTransition {
  return { from, to, permission: null, labelKey: "transition" };
}

function definition(changes: Partial<LooseDefinition> = {}): LooseDefinition {
  return {
    key: "requests.request",
    model: "Invitation",
    field: "status",
    initial: "draft",
    statuses: { draft: status, submitted: status, approved: status },
    transitions: {
      submit: transition(["draft"], "submitted"),
      approve: transition(["submitted"], "approved"),
    },
    ...changes,
  };
}

function definitionError(changes: Partial<LooseDefinition> = {}): string {
  try {
    defineLoosely(definition(changes));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "accepted";
}

describe("defineWorkflow", () => {
  it("returns the definition with its module, frozen, without loading the database", async () => {
    const { requestWorkflow } = await import("./request-workflow-fixture");

    expect(requestWorkflow).toMatchObject({
      key: "requests.request",
      module: "requests",
      model: "Invitation",
      field: "status",
      initial: "draft",
      statuses: {
        draft: { labelKey: "status-draft", badge: "secondary" },
        submitted: { labelKey: "status-submitted", badge: "info" },
        approved: { labelKey: "status-approved", badge: "success" },
        cancelled: { labelKey: "status-cancelled", badge: "destructive" },
      },
      transitions: {
        submit: {
          from: ["draft"],
          to: "submitted",
          permission: null,
          labelKey: "transition-submit",
        },
        approve: {
          from: ["submitted"],
          to: "approved",
          permission: "organizations.manage-settings",
          labelKey: "transition-approve",
          refuse: expect.any(Function),
        },
        cancel: {
          from: ["draft", "submitted", "approved"],
          to: "cancelled",
          permission: "organizations.manage-settings",
          labelKey: "transition-cancel",
          reason: "required",
          destructive: true,
        },
      },
    });
    expect(Object.isFrozen(requestWorkflow)).toBe(true);
  });

  it("keeps the order of the statuses and transitions", () => {
    const workflow = defineLoosely(definition());

    expect(Object.keys(workflow.statuses)).toEqual([
      "draft",
      "submitted",
      "approved",
    ]);
    expect(Object.keys(workflow.transitions)).toEqual(["submit", "approve"]);
  });

  it("takes the module from a key with dashes", () => {
    expect(
      defineLoosely(definition({ key: "sales-orders.credit-note" })).module,
    ).toBe("sales-orders");
  });

  it.each([
    "request",
    "requests.",
    ".request",
    "requests.request.line",
    "requests.request!",
    "my requests.request",
    "",
  ])("refuses the key %j", (key) => {
    expect(definitionError({ key })).toBe(
      `workflow ${key}: the key must look like <module>.<name>`,
    );
  });

  it.each([
    ["its only status", ["submitted"]],
    ["the last of its statuses", ["draft", "submitted"]],
  ])("refuses a transition that leads to %s", (_, from) => {
    expect(
      definitionError({
        transitions: { approve: transition(from, "submitted") },
      }),
    ).toBe(
      "workflow requests.request: transition approve must change the status",
    );
  });

  it("refuses a transition from no status", () => {
    expect(
      definitionError({
        transitions: {
          submit: transition(["draft"], "submitted"),
          approve: transition([], "approved"),
        },
      }),
    ).toBe(
      "workflow requests.request: transition approve needs at least one status in from",
    );
  });

  it("accepts a status that is in no transition", () => {
    expect(
      definitionError({
        statuses: {
          draft: status,
          submitted: status,
          approved: status,
          imported: status,
        },
      }),
    ).toBe("accepted");
  });
});

describe("a retired status", () => {
  it("cannot be the initial one", () => {
    expect(
      definitionError({
        initial: "old",
        statuses: { old: retired, draft: status },
        transitions: { reopen: transition(["old"], "draft") },
      }),
    ).toBe("workflow requests.request: retired status old cannot be initial");
  });

  it("cannot be the target of a transition", () => {
    expect(
      definitionError({
        statuses: { draft: status, old: retired },
        transitions: { reopen: transition(["draft"], "old") },
      }),
    ).toBe(
      "workflow requests.request: transition reopen cannot lead to retired status old",
    );
  });

  it("can be left", () => {
    expect(
      definitionError({
        statuses: { draft: status, old: retired },
        transitions: { reopen: transition(["old"], "draft") },
      }),
    ).toBe("accepted");
  });
});

function withStatusNamed(name: string): Partial<LooseDefinition> {
  return { statuses: { draft: status, [name]: status }, transitions: {} };
}

function withTransitionNamed(name: string): Partial<LooseDefinition> {
  return { transitions: { [name]: transition(["draft"], "submitted") } };
}

describe("the names of statuses and transitions", () => {
  const refused = [
    "in progress",
    "",
    "x".repeat(65),
    "in.progress",
    "zażółć",
    "done!",
    "!done",
    "done\n",
  ];
  const accepted = [
    "in-progress",
    "in_progress",
    "DONE",
    "step2",
    "7",
    "x",
    "x".repeat(64),
  ];

  it.each(refused)("refuses the status %j", (name) => {
    expect(definitionError(withStatusNamed(name))).toBe(NAMES_MESSAGE);
  });

  it.each(refused)("refuses the transition %j", (name) => {
    expect(definitionError(withTransitionNamed(name))).toBe(NAMES_MESSAGE);
  });

  it.each(accepted)("accepts the status %j", (name) => {
    expect(definitionError(withStatusNamed(name))).toBe("accepted");
  });

  it.each(accepted)("accepts the transition %j", (name) => {
    expect(definitionError(withTransitionNamed(name))).toBe("accepted");
  });

  test.prop([fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/)])(
    "accepts every name of 1 to 64 letters, digits, - and _",
    (name) => {
      expect(definitionError(withStatusNamed(name))).toBe("accepted");
      expect(definitionError(withTransitionNamed(name))).toBe("accepted");
    },
  );

  test.prop([
    fc.stringMatching(/^[A-Za-z0-9_-]{0,20}$/),
    fc.constantFrom(" ", ".", "/", ":", "\t", "\n", "é", "$"),
    fc.stringMatching(/^[A-Za-z0-9_-]{0,20}$/),
  ])("refuses every name with another character", (before, other, after) => {
    const name = `${before}${other}${after}`;

    expect(definitionError(withStatusNamed(name))).toBe(NAMES_MESSAGE);
    expect(definitionError(withTransitionNamed(name))).toBe(NAMES_MESSAGE);
  });
});

describe("two definitions with one key", () => {
  const TWICE = "workflow requests.request: two definitions use this key";

  it.each([
    ["model", { model: "OrganizationModuleSetup" }],
    ["field", { field: "email" }],
  ])("are refused when the %s differs", (_, changes) => {
    expect(definitionError()).toBe("accepted");
    expect(definitionError(changes)).toBe(TWICE);
  });

  it("are accepted when both are the same", () => {
    expect(definitionError()).toBe("accepted");
    expect(definitionError()).toBe("accepted");
  });

  it("are accepted in development, where a file is evaluated again", () => {
    vi.stubEnv("NODE_ENV", "development");

    expect(definitionError()).toBe("accepted");
    expect(definitionError({ field: "email" })).toBe("accepted");
  });

  it("are refused in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(definitionError()).toBe("accepted");
    expect(definitionError({ field: "email" })).toBe(TWICE);
  });

  it("do not count a definition that was refused", () => {
    expect(
      definitionError({
        field: "email",
        transitions: { "": transition(["draft"], "approved") },
      }),
    ).toBe(NAMES_MESSAGE);
    expect(definitionError()).toBe("accepted");
  });
});

it("accepts two workflows on the same field, for two paths of one record type", () => {
  expect(definitionError({ key: "requests.request" })).toBe("accepted");
  expect(definitionError({ key: "requests.credit-note" })).toBe("accepted");
});

it("accepts two workflows on two fields of one model", () => {
  expect(definitionError({ key: "requests.request" })).toBe("accepted");
  expect(definitionError({ key: "requests.payment", field: "email" })).toBe(
    "accepted",
  );
});
