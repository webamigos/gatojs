import { describe, expect, it } from "vitest";
import { slotRegistry } from "@/shared/lib/modules/slots";
import { slotDefinitions, slots } from "../slots";

const socialProviders = slots.filter(
  ({ id }) => id === "auth.social-providers",
);
const authEntry = {
  module: "auth",
  value: { slotDefinitions, slots: socialProviders },
};

const OFF = {
  modules: {
    auth: {
      slots: { "auth.methods": { "auth.social-providers": null } },
    },
  },
};

describe("auth social providers contribution", () => {
  it("auth slots contain exactly the social providers, sign-in methods and two-factor contributions", () => {
    expect(slots.map(({ id }) => id).sort()).toEqual([
      "auth.sign-in-methods",
      "auth.social-providers",
      "auth.two-factor",
    ]);
  });

  it("contributes auth.social-providers to auth.methods with priority 10", () => {
    const registered = slotRegistry(
      { slots: [authEntry], clientSlots: [] },
      {},
    ).filter(({ slot }) => slot === "auth.methods");

    expect(registered).toHaveLength(1);
    expect(registered[0]).toMatchObject({
      module: "auth",
      slot: "auth.methods",
      id: "auth.social-providers",
      priority: 10,
    });
    expect(registered[0].roles).toBeUndefined();
  });

  it("is removed by a null override in the config", () => {
    expect(
      slotRegistry({ slots: [authEntry], clientSlots: [] }, OFF).filter(
        ({ slot }) => slot === "auth.methods",
      ),
    ).toEqual([]);
  });

  it("can be reordered by a priority override", () => {
    const registered = slotRegistry(
      { slots: [authEntry], clientSlots: [] },
      {
        modules: {
          auth: {
            slots: {
              "auth.methods": { "auth.social-providers": { priority: 500 } },
            },
          },
        },
      },
    );

    expect(
      registered.find(({ id }) => id === "auth.social-providers")?.priority,
    ).toBe(500);
  });
});
