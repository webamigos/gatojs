import { describe, expect, expectTypeOf, it } from "vitest";
import type { NavItemId } from "@/extension-points.generated";
import {
  defineGatoConfig,
  type GatoConfig,
  type ProjectGatoConfig,
} from "../gato-config";

type ProjectGroup = NonNullable<ProjectGatoConfig["navGroups"]>[string];
type ProjectItem = ProjectGroup["items"][number];

const label = { en: "Settings", pl: "Ustawienia" };

describe("defineGatoConfig: navGroups", () => {
  it("suggests the known nav ids in items and accepts another text", () => {
    expectTypeOf<Extract<ProjectItem, NavItemId>>().toEqualTypeOf<NavItemId>();
    expectTypeOf<string>().toExtend<ProjectItem>();
    expectTypeOf<number>().not.toExtend<ProjectItem>();
  });

  it("accepts a GatoConfig where the project's type is asked for", () => {
    expectTypeOf<GatoConfig>().toExtend<ProjectGatoConfig>();
  });

  it("returns the groups unchanged", () => {
    const config = {
      navGroups: {
        settings: {
          label,
          icon: "settings",
          order: 90,
          items: ["users.list", "invoices.list"],
        },
      },
    };
    expect(defineGatoConfig(config)).toBe(config);
  });

  it("rejects a group without a label, an icon, an order or items at compile time", () => {
    const configs = [
      defineGatoConfig({
        navGroups: {
          // @ts-expect-error label is required
          settings: { icon: "settings", order: 90, items: ["users.list"] },
        },
      }),
      defineGatoConfig({
        navGroups: {
          // @ts-expect-error icon is required
          settings: { label, order: 90, items: ["users.list"] },
        },
      }),
      defineGatoConfig({
        navGroups: {
          // @ts-expect-error order is required
          settings: { label, icon: "settings", items: ["users.list"] },
        },
      }),
      defineGatoConfig({
        navGroups: {
          // @ts-expect-error items is required
          settings: { label, icon: "settings", order: 90 },
        },
      }),
    ];
    expect(configs).toHaveLength(4);
  });

  it("rejects an order that is a text at compile time", () => {
    const config = defineGatoConfig({
      navGroups: {
        settings: {
          label,
          icon: "settings",
          // @ts-expect-error order is a number
          order: "90",
          items: ["users.list"],
        },
      },
    });
    expect(config.navGroups?.settings.order).toBe("90");
  });
});
