import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../define-module";
import {
  applyGatoConfig,
  GatoConfigError,
  gatoConfigProblems,
} from "../gato-config";

function moduleNeeding(key: string, requires?: readonly string[]): ModuleDef {
  const moduleDef: ModuleDef = { key, nav: [], routePrefixes: [] };
  return requires === undefined ? moduleDef : { ...moduleDef, requires };
}

function errorOf(run: () => unknown): GatoConfigError {
  try {
    run();
  } catch (error) {
    if (error instanceof GatoConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected GatoConfigError");
}

const aNeedsB = [moduleNeeding("a", ["b"]), moduleNeeding("b")];

describe("gatoConfigProblems: a module that needs a disabled module", () => {
  it("names the disabled module, the module that needs it and both ways out", () => {
    expect(
      gatoConfigProblems(aNeedsB, { modules: { b: { enabled: false } } }),
    ).toEqual(["modules.b: a needs this module; enable b or disable a"]);
  });

  it("is reported when the module that needs it is explicitly enabled", () => {
    expect(
      gatoConfigProblems(aNeedsB, {
        modules: { a: { enabled: true }, b: { enabled: false } },
      }),
    ).toEqual(["modules.b: a needs this module; enable b or disable a"]);
  });

  it("is reported when the needed module comes first in the registry", () => {
    expect(
      gatoConfigProblems([moduleNeeding("b"), moduleNeeding("a", ["b"])], {
        modules: { b: { enabled: false } },
      }),
    ).toEqual(["modules.b: a needs this module; enable b or disable a"]);
  });

  it.each([
    [
      "both are disabled",
      { modules: { a: { enabled: false }, b: { enabled: false } } },
    ],
    [
      "only the module that needs the other is disabled",
      { modules: { a: { enabled: false } } },
    ],
    ["nothing is configured", {}],
    [
      "the needed module is enabled true",
      { modules: { b: { enabled: true } } },
    ],
    ["the needed module has a config without enabled", { modules: { b: {} } }],
  ])("reports nothing when %s", (_name, config) => {
    expect(gatoConfigProblems(aNeedsB, config)).toEqual([]);
  });

  it("disabling a module nobody needs is fine", () => {
    expect(
      gatoConfigProblems([...aNeedsB, moduleNeeding("c", [])], {
        modules: { c: { enabled: false } },
      }),
    ).toEqual([]);
  });

  it("reports every module that needs the disabled one, a before c", () => {
    expect(
      gatoConfigProblems(
        [
          moduleNeeding("a", ["b"]),
          moduleNeeding("b"),
          moduleNeeding("c", ["b"]),
        ],
        { modules: { b: { enabled: false } } },
      ),
    ).toEqual([
      "modules.b: a needs this module; enable b or disable a",
      "modules.b: c needs this module; enable b or disable c",
    ]);
  });

  it("follows the registry order, not the alphabet or the config key order", () => {
    expect(
      gatoConfigProblems(
        [
          moduleNeeding("c", ["d"]),
          moduleNeeding("b"),
          moduleNeeding("a", ["b"]),
          moduleNeeding("d"),
        ],
        { modules: { b: { enabled: false }, d: { enabled: false } } },
      ),
    ).toEqual([
      "modules.d: c needs this module; enable d or disable c",
      "modules.b: a needs this module; enable b or disable a",
    ]);
  });

  it("reports every disabled requirement of one module in the order of requires", () => {
    expect(
      gatoConfigProblems(
        [
          moduleNeeding("a", ["d", "b"]),
          moduleNeeding("b"),
          moduleNeeding("d"),
        ],
        { modules: { b: { enabled: false }, d: { enabled: false } } },
      ),
    ).toEqual([
      "modules.d: a needs this module; enable d or disable a",
      "modules.b: a needs this module; enable b or disable a",
    ]);
  });

  it("reports a disabled second requirement when the first is enabled", () => {
    expect(
      gatoConfigProblems(
        [
          moduleNeeding("a", ["b", "d"]),
          moduleNeeding("b"),
          moduleNeeding("d"),
        ],
        { modules: { d: { enabled: false } } },
      ),
    ).toEqual(["modules.d: a needs this module; enable d or disable a"]);
  });

  it("in a chain a, b, c with c disabled only b is reported", () => {
    expect(
      gatoConfigProblems(
        [
          moduleNeeding("a", ["b"]),
          moduleNeeding("b", ["c"]),
          moduleNeeding("c"),
        ],
        { modules: { c: { enabled: false } } },
      ),
    ).toEqual(["modules.c: b needs this module; enable c or disable b"]);
  });

  it("a requirement that is not installed is not reported", () => {
    expect(gatoConfigProblems([moduleNeeding("a", ["x"])], {})).toEqual([]);
  });

  it("a requirement that is not installed but disabled in the config is only an unknown module", () => {
    expect(
      gatoConfigProblems([moduleNeeding("a", ["x"])], {
        modules: { x: { enabled: false } },
      }),
    ).toEqual(["modules.x: unknown module: x"]);
  });

  it("is reported next to the other config problems", () => {
    const problems = gatoConfigProblems(aNeedsB, {
      modules: { b: { enabled: false }, billing: {} },
    });
    expect(problems).toHaveLength(2);
    expect(problems).toEqual(
      expect.arrayContaining([
        "modules.b: a needs this module; enable b or disable a",
        "modules.billing: unknown module: billing",
      ]),
    );
  });
});

describe("applyGatoConfig: a module that needs a disabled module", () => {
  it("throws GatoConfigError with the problem, like every other config problem", () => {
    const error = errorOf(() =>
      applyGatoConfig(aNeedsB, { modules: { b: { enabled: false } } }),
    );
    expect(error.problems).toEqual([
      "modules.b: a needs this module; enable b or disable a",
    ]);
    expect(error.message).toBe(
      "Invalid src/gato.config.ts:\n- modules.b: a needs this module; enable b or disable a",
    );
  });

  it("starts without both modules when both are disabled", () => {
    expect(
      applyGatoConfig([...aNeedsB, moduleNeeding("c")], {
        modules: { a: { enabled: false }, b: { enabled: false } },
      }).map((moduleDef) => moduleDef.key),
    ).toEqual(["c"]);
  });
});
