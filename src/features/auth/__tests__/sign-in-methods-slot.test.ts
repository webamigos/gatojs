import { describe, expect, it } from "vitest";
import { slotConfigProblems, slotRegistry } from "@/shared/lib/modules/slots";
import { slotDefinitions as accountSlotDefinitions } from "@/features/account/slots";
import { slotDefinitions, slots } from "../slots";

const signInMethods = slots.filter(({ id }) => id === "auth.sign-in-methods");

const input = {
  slots: [
    { module: "account", value: { slotDefinitions: accountSlotDefinitions } },
    { module: "auth", value: { slotDefinitions, slots: signInMethods } },
  ],
  clientSlots: [],
};

describe("auth contribution to account.sections", () => {
  it("registers auth.sign-in-methods in account.sections without config problems", () => {
    expect(slotConfigProblems(input, {})).toEqual([]);
    expect(
      slotRegistry(input, {}).map(({ id, slot, module, priority }) => ({
        id,
        slot,
        module,
        priority,
      })),
    ).toEqual([
      {
        id: "auth.sign-in-methods",
        slot: "account.sections",
        module: "auth",
        priority: 50,
      },
    ]);
  });

  it("lets the config remove the section", () => {
    const config = {
      modules: {
        account: {
          slots: { "account.sections": { "auth.sign-in-methods": null } },
        },
      },
    };

    expect(slotConfigProblems(input, config)).toEqual([]);
    expect(slotRegistry(input, config)).toEqual([]);
  });
});
