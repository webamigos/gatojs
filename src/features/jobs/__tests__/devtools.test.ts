// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createDevtoolsTabRegistry } from "@/features/devtools/contracts/devtools-tabs";
import { devtoolsTabs } from "../devtools";

describe("jobs devtools tab definition", () => {
  it("declares one tab, jobs.queues, at priority 50 labelled Jobs for the jobs.enqueue kind", () => {
    expect(devtoolsTabs).toStrictEqual([
      {
        id: "jobs.queues",
        priority: 50,
        label: "Jobs",
        labelKey: "jobs.nav",
        kinds: ["jobs.enqueue"],
        component: expect.any(Function),
      },
    ]);
  });

  it("passes the dev console tab registry as the jobs module's tab", () => {
    const registry = createDevtoolsTabRegistry([
      { module: "jobs", value: devtoolsTabs },
    ]);

    expect(registry.map(({ module, id }) => [module, id])).toStrictEqual([
      ["jobs", "jobs.queues"],
    ]);
  });

  it("loads a component as the default export of devtools-tab", async () => {
    const loaded = await devtoolsTabs[0].component();

    expect(typeof loaded.default).toBe("function");
  });
});
