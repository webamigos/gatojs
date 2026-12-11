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

  it("keeps the placeholder for tabs that are not built yet", () => {
    expect(componentOf("commands")).toBe(EmptyTab);
    expect(componentOf("logs")).toBe(EmptyTab);
  });
});
