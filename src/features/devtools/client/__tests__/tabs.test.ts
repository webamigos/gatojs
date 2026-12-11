import { describe, expect, it } from "vitest";
import { CORE_TAB_IDS, CORE_TABS } from "../tabs";

describe("core tabs", () => {
  it("has the nine core tab ids in order", () => {
    expect([...CORE_TAB_IDS]).toEqual([
      "commands",
      "events",
      "context",
      "permissions",
      "database",
      "requests",
      "logs",
      "modules",
      "slots",
    ]);
  });

  it("registers one component per id", () => {
    expect(CORE_TABS.map((tab) => tab.id)).toEqual([
      "commands",
      "events",
      "context",
      "permissions",
      "database",
      "requests",
      "logs",
      "modules",
      "slots",
    ]);
    expect(CORE_TABS.every((tab) => typeof tab.component === "function")).toBe(
      true,
    );
  });
});
