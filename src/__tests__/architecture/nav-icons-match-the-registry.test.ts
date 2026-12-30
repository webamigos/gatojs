// @vitest-environment node
import { describe, expect, it } from "vitest";
import gatoConfig from "@/gato.config";
import { modules } from "@/modules.data.generated";
import { navIcons } from "@/nav-icons.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

const HOW_TO_FIX =
  "Run: npx gato generate. It reads module.ts as text: write nav as a literal list in that file, and each icon as a plain string.";

const HOW_TO_FIX_A_GROUP =
  "Run: npx gato generate. It reads src/gato.config.ts as text: write navGroups as a literal object in that file, and each icon as a plain string.";

const registry: readonly ModuleDef[] = modules;

function groupsWithoutIcon(
  navGroups: GatoConfig["navGroups"],
  icons: Readonly<Record<string, unknown>>,
): string[] {
  return Object.entries(navGroups ?? {})
    .filter(([, group]) => !Object.hasOwn(icons, group.icon))
    .map(([id, group]) => `${id}: ${group.icon}`);
}

describe("src/nav-icons.generated.ts", () => {
  it("has the icon of every nav item in the module registry", () => {
    const missing = registry
      .flatMap((moduleDef) => moduleDef.nav.map((item) => item.icon))
      .filter((icon) => !Object.hasOwn(navIcons, icon));
    expect(missing, HOW_TO_FIX).toEqual([]);
  });

  it("has the icon of every group in the configuration of the project", () => {
    expect(
      groupsWithoutIcon(gatoConfig.navGroups, navIcons),
      HOW_TO_FIX_A_GROUP,
    ).toEqual([]);
  });
});

describe("the check of the icons of groups", () => {
  const settings = {
    label: { en: "Settings" },
    order: 90,
    items: ["users.list"],
  };

  it("names each group whose icon is not in the generated file", () => {
    expect(
      groupsWithoutIcon(
        {
          settings: { ...settings, icon: "settings" },
          records: { ...settings, icon: "folder" },
          broken: { ...settings, icon: "constructor" },
        },
        { settings: true },
      ),
    ).toEqual(["records: folder", "broken: constructor"]);
  });

  it("accepts a configuration without groups", () => {
    expect(groupsWithoutIcon(undefined, {})).toEqual([]);
  });
});
