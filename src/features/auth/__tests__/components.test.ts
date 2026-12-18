import { describe, expect, it } from "vitest";
import {
  componentConfigProblems,
  type ComponentsModule,
  type GatoComponents,
} from "@/shared/lib/modules/component-overrides";
import { gatoConfigProblems } from "@/shared/lib/modules/gato-config";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { componentHandles } from "../components";

const authEntry = { module: "auth", value: { componentHandles } };

function choices(value: Record<string, unknown>): GatoComponents {
  return value as GatoComponents;
}

describe("auth component handles", () => {
  it("declares exactly the four form handles", () => {
    expect(componentHandles).toEqual([
      { id: "auth.sign-in-form" },
      { id: "auth.sign-up-form" },
      { id: "auth.forgot-password-form" },
      { id: "auth.reset-password-form" },
    ]);
  });

  it.each([
    "auth.sign-in-form",
    "auth.sign-up-form",
    "auth.forgot-password-form",
    "auth.reset-password-form",
  ])("src/gato.components.ts can choose %s without a problem", (id) => {
    expect(
      componentConfigProblems(
        [authEntry as { module: string; value: ComponentsModule }],
        {},
        choices({ [id]: null }),
      ),
    ).toEqual([]);
  });

  it("a misspelled auth handle is an unknown component handle", () => {
    expect(
      componentConfigProblems(
        [authEntry as { module: string; value: ComponentsModule }],
        {},
        choices({ "auth.sign-in": null }),
      ),
    ).toEqual([
      "components.auth.sign-in: unknown component handle: auth.sign-in",
    ]);
  });

  it("an override of auth.sign-in-form in src/gato.config.ts is refused", () => {
    const authModule: ModuleDef = {
      key: "auth",
      nav: [],
      routePrefixes: ["/sign-in"],
    };
    expect(
      gatoConfigProblems([authModule], {
        modules: { auth: { components: { "auth.sign-in-form": null } } },
      } as never),
    ).toEqual([
      "modules.auth.components: component overrides belong in src/gato.components.ts, not src/gato.config.ts",
    ]);
  });
});
