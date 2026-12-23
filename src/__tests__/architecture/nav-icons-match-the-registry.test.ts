// @vitest-environment node
import { describe, expect, it } from "vitest";
import { modules } from "@/modules.data.generated";
import { navIcons } from "@/nav-icons.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const HOW_TO_FIX =
  "Run: npm run gato -- generate. It reads module.ts as text: write nav as a literal list in that file, and each icon as a plain string.";

const registry: readonly ModuleDef[] = modules;

describe("src/nav-icons.generated.ts", () => {
  it("has the icon of every nav item in the module registry", () => {
    const missing = registry
      .flatMap((moduleDef) => moduleDef.nav.map((item) => item.icon))
      .filter((icon) => !Object.hasOwn(navIcons, icon));
    expect(missing, HOW_TO_FIX).toEqual([]);
  });
});
