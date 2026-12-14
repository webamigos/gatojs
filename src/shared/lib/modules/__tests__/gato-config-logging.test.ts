import { test as fcTest, fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { ModuleDef } from "../define-module";
import {
  applyGatoConfig,
  defineGatoConfig,
  GatoConfigError,
  gatoConfigProblems,
  logRedactionKeysOf,
  loggingProblems,
  type GatoConfig,
} from "../gato-config";

function dashboardModule(): ModuleDef {
  return {
    key: "dashboard",
    nav: [],
    routePrefixes: ["/dashboard"],
  };
}

function sinksConfig(): GatoConfig {
  return { logging: { sinks: [] } } as unknown as GatoConfig;
}

describe("logging.redactKeys: valid config", () => {
  it("accepts distinct keys and returns them unchanged and in order", () => {
    const config: GatoConfig = { logging: { redactKeys: ["iban", "vatId"] } };
    expect(loggingProblems(config)).toEqual([]);
    expect(gatoConfigProblems([dashboardModule()], config)).toEqual([]);
    expect(logRedactionKeysOf(config)).toEqual(["iban", "vatId"]);
  });

  it("returns no keys and no problems for a config without logging", () => {
    expect(loggingProblems({})).toEqual([]);
    expect(gatoConfigProblems([dashboardModule()], {})).toEqual([]);
    expect(logRedactionKeysOf({})).toEqual([]);
  });

  it("returns no keys for an empty logging object and for an empty list", () => {
    expect(logRedactionKeysOf({ logging: {} })).toEqual([]);
    expect(loggingProblems({ logging: {} })).toEqual([]);
    expect(logRedactionKeysOf({ logging: { redactKeys: [] } })).toEqual([]);
    expect(loggingProblems({ logging: { redactKeys: [] } })).toEqual([]);
  });
});

describe("logging.redactKeys: blank keys", () => {
  it("reports a whitespace-only key with its index", () => {
    expect(loggingProblems({ logging: { redactKeys: ["iban", " "] } })).toEqual(
      ["logging.redactKeys[1]: must not be blank"],
    );
  });

  it.each([
    [[""], ["logging.redactKeys[0]: must not be blank"]],
    [["\t\n"], ["logging.redactKeys[0]: must not be blank"]],
    [
      ["", "iban", "  "],
      [
        "logging.redactKeys[0]: must not be blank",
        "logging.redactKeys[2]: must not be blank",
      ],
    ],
  ])("reports blank keys in %j", (redactKeys, expected) => {
    expect(loggingProblems({ logging: { redactKeys } })).toEqual(expected);
  });

  it("reports a blank key through gatoConfigProblems", () => {
    expect(
      gatoConfigProblems([dashboardModule()], {
        logging: { redactKeys: ["iban", " "] },
      }),
    ).toEqual(["logging.redactKeys[1]: must not be blank"]);
  });

  it("applyGatoConfig throws GatoConfigError naming the blank key", () => {
    let caught: unknown;
    try {
      applyGatoConfig([dashboardModule()], {
        logging: { redactKeys: ["iban", " "] },
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(GatoConfigError);
    expect((caught as GatoConfigError).problems).toEqual([
      "logging.redactKeys[1]: must not be blank",
    ]);
  });
});

describe("logging.redactKeys: duplicates", () => {
  it("treats keys equal after case and separator normalization as duplicates", () => {
    expect(
      loggingProblems({ logging: { redactKeys: ["iban", "I_BAN"] } }),
    ).toEqual(["logging.redactKeys[1]: duplicates iban"]);
  });

  it.each([
    [["iban", "iban"], ["logging.redactKeys[1]: duplicates iban"]],
    [["vat-id", "VatId"], ["logging.redactKeys[1]: duplicates vat-id"]],
    [
      ["a", "b", "A", "B"],
      [
        "logging.redactKeys[2]: duplicates a",
        "logging.redactKeys[3]: duplicates b",
      ],
    ],
    [
      ["iban", "IBAN", "i-b-a-n"],
      [
        "logging.redactKeys[1]: duplicates iban",
        "logging.redactKeys[2]: duplicates iban",
      ],
    ],
  ])("reports duplicates in %j", (redactKeys, expected) => {
    expect(loggingProblems({ logging: { redactKeys } })).toEqual(expected);
  });

  it("reports a duplicate through gatoConfigProblems", () => {
    expect(
      gatoConfigProblems([dashboardModule()], {
        logging: { redactKeys: ["iban", "I_BAN"] },
      }),
    ).toEqual(["logging.redactKeys[1]: duplicates iban"]);
  });

  it("a blank key is reported as blank and not as a duplicate of another blank key", () => {
    expect(loggingProblems({ logging: { redactKeys: [" ", ""] } })).toEqual([
      "logging.redactKeys[0]: must not be blank",
      "logging.redactKeys[1]: must not be blank",
    ]);
  });

  it("keys that differ in letters are not duplicates", () => {
    expect(
      loggingProblems({ logging: { redactKeys: ["iban", "pesel", "vatId"] } }),
    ).toEqual([]);
  });

  fcTest.prop([
    fc.stringMatching(/^[a-z]{2,8}$/),
    fc.constantFrom("upper", "dash", "underscore"),
  ])(
    "a key repeated with different case or separators is always reported as a duplicate",
    (key, variant) => {
      const repeated = {
        upper: key.toUpperCase(),
        dash: key.split("").join("-"),
        underscore: key.split("").join("_"),
      }[variant];
      expect(
        loggingProblems({ logging: { redactKeys: [key, repeated] } }),
      ).toEqual([`logging.redactKeys[1]: duplicates ${key}`]);
    },
  );
});

describe("logging.sinks", () => {
  it("rejects sinks in gato.config.ts and points at log-sink.ts", () => {
    expect(loggingProblems(sinksConfig())).toEqual([
      "logging.sinks: log sinks live in src/features/<module>/log-sink.ts",
    ]);
    expect(gatoConfigProblems([dashboardModule()], sinksConfig())).toEqual([
      "logging.sinks: log sinks live in src/features/<module>/log-sink.ts",
    ]);
  });

  it("reports sinks together with a blank key", () => {
    const config = {
      logging: { redactKeys: [" "], sinks: [] },
    } as unknown as GatoConfig;
    expect(loggingProblems(config).sort()).toEqual([
      "logging.redactKeys[0]: must not be blank",
      "logging.sinks: log sinks live in src/features/<module>/log-sink.ts",
    ]);
  });

  it("is a type error to pass sinks to defineGatoConfig", () => {
    const config = defineGatoConfig({
      // @ts-expect-error sinks live in src/features/<module>/log-sink.ts
      logging: { sinks: [] },
    });
    expect(config.logging).toEqual({ sinks: [] });
  });

  it("is a type error to pass non-string redact keys", () => {
    const config = defineGatoConfig({
      // @ts-expect-error redactKeys is a list of strings
      logging: { redactKeys: [1] },
    });
    expect(config.logging).toEqual({ redactKeys: [1] });
  });

  it("accepts redactKeys in defineGatoConfig", () => {
    expect(
      defineGatoConfig({ logging: { redactKeys: ["iban"] } }).logging,
    ).toEqual({ redactKeys: ["iban"] });
  });
});
