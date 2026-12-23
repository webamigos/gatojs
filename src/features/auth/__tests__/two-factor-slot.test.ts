import { describe, expect, it } from "vitest";
import { slotConfigProblems, slotRegistry } from "@/shared/lib/modules/slots";
import { slotDefinitions as accountSlotDefinitions } from "@/features/account/slots";
import { slotDefinitions, slots } from "../slots";

const input = {
  slots: [
    { module: "account", value: { slotDefinitions: accountSlotDefinitions } },
    { module: "auth", value: { slotDefinitions, slots } },
  ],
  clientSlots: [],
};

function accountSections(config: Parameters<typeof slotRegistry>[1]) {
  return slotRegistry(input, config)
    .filter(({ slot }) => slot === "account.sections")
    .map(({ id, module, priority }) => ({ id, module, priority }));
}

describe("the two-factor contribution to account.sections", () => {
  it("comes right after the sign-in methods", () => {
    expect(slotConfigProblems(input, {})).toEqual([]);
    expect(accountSections({})).toEqual([
      { id: "auth.sign-in-methods", module: "auth", priority: 50 },
      { id: "auth.two-factor", module: "auth", priority: 60 },
    ]);
  });

  it("is open to every role, because every user has an account page", () => {
    const section = slots.find(({ id }) => id === "auth.two-factor");

    expect(section).toBeDefined();
    expect(section?.roles).toBeUndefined();
  });

  it("can be removed by the config of a project", () => {
    const config = {
      modules: {
        account: { slots: { "account.sections": { "auth.two-factor": null } } },
      },
    };

    expect(slotConfigProblems(input, config)).toEqual([]);
    expect(accountSections(config)).toEqual([
      { id: "auth.sign-in-methods", module: "auth", priority: 50 },
    ]);
  });
});
