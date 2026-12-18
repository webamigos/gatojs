import { describe, expect, it } from "vitest";
import { movedVariableHints, successHints } from "../report.js";
import type { SourceSnapshot } from "../snapshot.js";

type Manifest = { name: string; env: { name: string; example: string }[] };

function target(manifests: Manifest[]): SourceSnapshot {
  return {
    version: "0.2.0",
    manifests,
    files: new Map(),
  } as unknown as SourceSnapshot;
}

const RESEND: Manifest = {
  name: "mail-resend",
  env: [{ name: "RESEND_API_KEY", example: "" }],
};

const RESEND_WITH_SECRET: Manifest = {
  name: "mail-resend",
  env: [
    { name: "RESEND_API_KEY", example: "" },
    { name: "RESEND_WEBHOOK_SECRET", example: "" },
  ],
};

const SINGLE_HINT =
  "RESEND_API_KEY is now read by module mail-resend, which is not installed: run npm run gato -- add mail-resend";

describe("movedVariableHints", () => {
  it("points at the module that now reads a variable the project sets", () => {
    expect(
      movedVariableHints({
        projectEnv: { RESEND_API_KEY: "re_1" },
        installed: ["core", "jobs"],
        target: target([RESEND]),
      }),
    ).toEqual([SINGLE_HINT]);
  });

  it("stays silent when the module is already installed", () => {
    expect(
      movedVariableHints({
        projectEnv: { RESEND_API_KEY: "re_1" },
        installed: ["core", "mail-resend"],
        target: target([RESEND]),
      }),
    ).toEqual([]);
  });

  it("stays silent when the variable has an empty value", () => {
    expect(
      movedVariableHints({
        projectEnv: { RESEND_API_KEY: "" },
        installed: ["core"],
        target: target([RESEND]),
      }),
    ).toEqual([]);
  });

  it("stays silent when the project has no variables at all", () => {
    expect(
      movedVariableHints({
        projectEnv: {},
        installed: ["core"],
        target: target([RESEND]),
      }),
    ).toEqual([]);
  });

  it("stays silent when the project sets a variable no module declares", () => {
    expect(
      movedVariableHints({
        projectEnv: { UNRELATED: "x" },
        installed: ["core"],
        target: target([RESEND]),
      }),
    ).toEqual([]);
  });

  it("writes one line per module with the set variables joined", () => {
    expect(
      movedVariableHints({
        projectEnv: {
          RESEND_API_KEY: "re_1",
          RESEND_WEBHOOK_SECRET: "whsec_1",
        },
        installed: ["core"],
        target: target([RESEND_WITH_SECRET]),
      }),
    ).toEqual([
      "RESEND_API_KEY, RESEND_WEBHOOK_SECRET are now read by module mail-resend, which is not installed: run npm run gato -- add mail-resend",
    ]);
  });

  it("lists only the variables that are set when a module declares more", () => {
    expect(
      movedVariableHints({
        projectEnv: { RESEND_API_KEY: "re_1", RESEND_WEBHOOK_SECRET: "" },
        installed: ["core"],
        target: target([RESEND_WITH_SECRET]),
      }),
    ).toEqual([SINGLE_HINT]);
  });

  it("writes one line for each uninstalled module", () => {
    const hints = movedVariableHints({
      projectEnv: { RESEND_API_KEY: "re_1", SES_REGION: "eu-west-1" },
      installed: ["core"],
      target: target([
        RESEND,
        { name: "mail-ses", env: [{ name: "SES_REGION", example: "" }] },
      ]),
    });
    expect([...hints].sort()).toEqual([
      SINGLE_HINT,
      "SES_REGION is now read by module mail-ses, which is not installed: run npm run gato -- add mail-ses",
    ]);
  });

  it("gives no hint for a variable declared by an installed module", () => {
    expect(
      movedVariableHints({
        projectEnv: { DEMO_TOKEN: "abc" },
        installed: ["core", "demo"],
        target: target([
          { name: "demo", env: [{ name: "DEMO_TOKEN", example: "" }] },
        ]),
      }),
    ).toEqual([]);
  });

  it("never prints the value of a variable", () => {
    const hints = movedVariableHints({
      projectEnv: { RESEND_API_KEY: "re_secret_value" },
      installed: ["core"],
      target: target([RESEND]),
    });
    expect(hints).toEqual([SINGLE_HINT]);
    expect(hints.join("\n")).not.toContain("re_secret_value");
  });
});

describe("successHints: moved variables", () => {
  it("appends the moved-variable hint after the existing hints", () => {
    expect(
      successHints(target([]), target([RESEND]), {
        projectEnv: { RESEND_API_KEY: "re_1" },
        installed: ["core"],
      }),
    ).toEqual([
      "New variables in .env.example: RESEND_API_KEY; add them to .env",
      SINGLE_HINT,
    ]);
  });

  it("adds nothing when the extra argument is omitted", () => {
    expect(successHints(target([RESEND]), target([RESEND]))).toEqual([]);
  });

  it("adds nothing when no set variable moved", () => {
    expect(
      successHints(target([RESEND]), target([RESEND]), {
        projectEnv: { RESEND_API_KEY: "" },
        installed: ["core"],
      }),
    ).toEqual([]);
  });
});
