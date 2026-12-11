import { describe, expect, it } from "vitest";
import { CORE_TABS } from "../tabs";
import { EmptyTab } from "../tabs/empty-tab";
import { ModulesTab } from "../tabs/modules";
import { SlotsTab } from "../tabs/slots";

const componentOf = (id: string) =>
  CORE_TABS.find((tab) => tab.id === id)?.component;

describe("core tab components", () => {
  it("maps modules and slots to their real components", () => {
    expect(componentOf("modules")).toBe(ModulesTab);
    expect(componentOf("slots")).toBe(SlotsTab);
  });

  it("has no core tab left on the placeholder", () => {
    for (const tab of CORE_TABS) {
      expect(tab.component).not.toBe(EmptyTab);
    }
  });
});
