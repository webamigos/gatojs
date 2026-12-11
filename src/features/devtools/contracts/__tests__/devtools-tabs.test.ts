import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import {
  DevtoolsTabError,
  createDevtoolsTabRegistry,
  defineDevtoolsTab,
  entriesForTab,
  type DevtoolsTabDefinition,
} from "../devtools-tabs";

const loader: DevtoolsTabDefinition["component"] = () =>
  Promise.resolve({ default: () => null });

function tab(
  overrides: Partial<DevtoolsTabDefinition> = {},
): DevtoolsTabDefinition {
  return {
    id: "jobs.queues",
    priority: 50,
    label: "Jobs",
    kinds: ["jobs.enqueue"],
    component: loader,
    ...overrides,
  };
}

function problemsOf(
  value: readonly DevtoolsTabDefinition[],
  module = "jobs",
): string[] {
  try {
    createDevtoolsTabRegistry([{ module, value }]);
  } catch (error) {
    return (error as Error).message.split("\n");
  }
  return [];
}

describe("defineDevtoolsTab", () => {
  it("returns the definition it was given", () => {
    const definition = tab();

    expect(defineDevtoolsTab(definition)).toBe(definition);
  });
});

describe("DevtoolsTabError", () => {
  it("is named DevtoolsTabError and is an Error", () => {
    const error = new DevtoolsTabError("x");

    expect(error.name).toBe("DevtoolsTabError");
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("x");
  });
});

describe("createDevtoolsTabRegistry", () => {
  it("accepts a tab whose id and kinds belong to its module", () => {
    const registry = createDevtoolsTabRegistry([
      { module: "jobs", value: [tab()] },
    ]);

    expect(registry).toHaveLength(1);
    expect(registry[0]).toMatchObject({
      module: "jobs",
      id: "jobs.queues",
      label: "Jobs",
      kinds: ["jobs.enqueue"],
    });
  });

  it("returns an empty registry for no modules", () => {
    expect(createDevtoolsTabRegistry([])).toEqual([]);
  });

  it("rejects an id without the module prefix", () => {
    expect(problemsOf([tab({ id: "queues" })])).toEqual([
      'devtools tab id must start with "jobs.": queues',
    ]);
  });

  it("rejects an id that starts with the module name but not with its dot", () => {
    expect(problemsOf([tab({ id: "jobsqueues" })])).toEqual([
      'devtools tab id must start with "jobs.": jobsqueues',
    ]);
  });

  it("rejects an id of another module", () => {
    expect(problemsOf([tab({ id: "runs.queues" })])).toEqual([
      'devtools tab id must start with "jobs.": runs.queues',
    ]);
  });

  it("rejects two tabs with the same id", () => {
    expect(problemsOf([tab(), tab({ label: "Again" })])).toEqual([
      "duplicate devtools tab: jobs.queues",
    ]);
  });

  it("rejects the same id declared by two modules", () => {
    expect(() =>
      createDevtoolsTabRegistry([
        { module: "jobs", value: [tab()] },
        { module: "jobs", value: [tab()] },
      ]),
    ).toThrow("duplicate devtools tab: jobs.queues");
  });

  it("rejects a kind of another module", () => {
    expect(problemsOf([tab({ kinds: ["runs.x"] })])).toEqual([
      'devtools tab jobs.queues has a kind outside "jobs.": runs.x',
    ]);
  });

  it("rejects a core kind", () => {
    expect(problemsOf([tab({ kinds: ["command"] })])).toEqual([
      'devtools tab jobs.queues has a kind outside "jobs.": command',
    ]);
  });

  it("rejects a kind that starts with the module name but not with its dot", () => {
    expect(problemsOf([tab({ kinds: ["jobsrunner.x"] })])).toEqual([
      'devtools tab jobs.queues has a kind outside "jobs.": jobsrunner.x',
    ]);
  });

  it("reports every offending kind of a tab", () => {
    expect(
      problemsOf([tab({ kinds: ["jobs.ok", "runs.a", "mail.b"] })]),
    ).toEqual([
      'devtools tab jobs.queues has a kind outside "jobs.": runs.a',
      'devtools tab jobs.queues has a kind outside "jobs.": mail.b',
    ]);
  });

  it("rejects a tab without kinds", () => {
    expect(problemsOf([tab({ kinds: [] })])).toEqual([
      "devtools tab jobs.queues must list at least one kind",
    ]);
  });

  it("reports several problems together in one error, in the documented order", () => {
    const problems = problemsOf([
      tab({ id: "queues", kinds: ["jobs.x"] }),
      tab({ id: "jobs.q", kinds: ["jobs.x"] }),
      tab({ id: "jobs.q", kinds: ["runs.x"] }),
      tab({ id: "jobs.empty", kinds: [] }),
    ]);

    expect(problems).toEqual([
      'devtools tab id must start with "jobs.": queues',
      "duplicate devtools tab: jobs.q",
      'devtools tab jobs.q has a kind outside "jobs.": runs.x',
      "devtools tab jobs.empty must list at least one kind",
    ]);
  });

  it("throws a DevtoolsTabError", () => {
    expect(() =>
      createDevtoolsTabRegistry([
        { module: "jobs", value: [tab({ id: "queues" })] },
      ]),
    ).toThrow(DevtoolsTabError);
  });

  it("sorts by priority, then by id", () => {
    const registry = createDevtoolsTabRegistry([
      {
        module: "jobs",
        value: [
          tab({ id: "jobs.c", priority: 10 }),
          tab({ id: "jobs.b", priority: 50 }),
          tab({ id: "jobs.a", priority: 50 }),
        ],
      },
      {
        module: "mail",
        value: [tab({ id: "mail.z", priority: 5, kinds: ["mail.x"] })],
      },
    ]);

    expect(registry.map((entry) => entry.id)).toEqual([
      "mail.z",
      "jobs.c",
      "jobs.a",
      "jobs.b",
    ]);
  });

  test.prop([
    fc.shuffledSubarray(["jobs.a", "jobs.b", "jobs.c", "jobs.d"], {
      minLength: 4,
    }),
  ])(
    "orders tabs of equal priority the same way for any input order",
    (ids) => {
      const registry = createDevtoolsTabRegistry([
        { module: "jobs", value: ids.map((id) => tab({ id, priority: 7 })) },
      ]);

      expect(registry.map((entry) => entry.id)).toEqual([
        "jobs.a",
        "jobs.b",
        "jobs.c",
        "jobs.d",
      ]);
    },
  );
});

describe("entriesForTab", () => {
  const entry = (kind: string, seq: number) => ({
    seq,
    at: "2026-12-11T10:00:00.000Z",
    session: "s1",
    requestId: null,
    page: null,
    kind,
    module: null,
    durationMs: null,
    data: null,
  });

  it("keeps only entries of the tab's kinds", () => {
    const entries = [
      entry("command", 1),
      entry("jobs.enqueue", 2),
      entry("runs.start", 3),
      entry("jobs.enqueue", 4),
    ];

    expect(
      entriesForTab(entries, ["jobs.enqueue"]).map((item) => item.seq),
    ).toEqual([2, 4]);
  });

  it("returns nothing for core kinds when the tab lists module kinds", () => {
    expect(entriesForTab([entry("log", 1)], ["jobs.enqueue"])).toEqual([]);
  });

  it("keeps entries of any of several kinds", () => {
    const entries = [
      entry("jobs.a", 1),
      entry("jobs.b", 2),
      entry("jobs.c", 3),
    ];

    expect(
      entriesForTab(entries, ["jobs.a", "jobs.c"]).map((item) => item.seq),
    ).toEqual([1, 3]);
  });
});
