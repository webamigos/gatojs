import { describe, expect, it } from "vitest";
import { humanReport, jsonReport } from "../report.js";
import type { ScaffoldReport } from "../types.js";

const written: ScaffoldReport = {
  ok: true,
  dryRun: false,
  created: ["src/features/notes/thing.ts"],
  updated: [".gato/state.json"],
  skipped: [],
  toTranslate: [],
  nextSteps: [],
  tests: [],
};

const detailed: ScaffoldReport = {
  ok: true,
  dryRun: false,
  created: ["src/features/notes/module.ts"],
  updated: [],
  skipped: [
    {
      path: "src/features/notes/i18n/en.json",
      reason: "key nav already has other text",
    },
  ],
  toTranslate: [{ path: "src/features/notes/i18n/pl.json", keys: ["nav"] }],
  nextSteps: ["npx prisma migrate dev --name add-notes"],
  tests: [
    {
      kind: "isolation",
      path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
      subjects: ["listNotesQuery"],
    },
  ],
};

describe("humanReport", () => {
  it("lists created and updated files on stdout", () => {
    expect(humanReport(written)).toEqual({
      stdout: "created src/features/notes/thing.ts\nupdated .gato/state.json\n",
      stderr: "",
    });
  });

  it("uses would create and would update on a dry run", () => {
    expect(humanReport({ ...written, dryRun: true })).toEqual({
      stdout:
        "would create src/features/notes/thing.ts\nwould update .gato/state.json\n",
      stderr: "",
    });
  });

  it("lists every problem of a refusal on stderr and nothing on stdout", () => {
    expect(
      humanReport({
        ok: false,
        problems: ["File exists: src/features/notes/thing.ts", "b"],
      }),
    ).toEqual({
      stdout: "",
      stderr:
        "Nothing was written:\n- File exists: src/features/notes/thing.ts\n- b\n",
    });
  });

  it("starts with the created files and then names skipped entries, files to translate, next steps and tests", () => {
    const { stdout } = humanReport(detailed);
    expect(stdout.startsWith("created src/features/notes/module.ts\n")).toBe(
      true,
    );
    expect(stdout).toContain("src/features/notes/i18n/en.json");
    expect(stdout).toContain("key nav already has other text");
    expect(stdout).toContain("src/features/notes/i18n/pl.json");
    expect(stdout).toContain("npx prisma migrate dev --name add-notes");
    expect(stdout).toContain(
      "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
    );
    expect(stdout).toContain("listNotesQuery");
  });
  it("prints each section with its title and joins keys and subjects with commas", () => {
    expect(
      humanReport({
        ...detailed,
        toTranslate: [
          { path: "src/features/notes/i18n/pl.json", keys: ["nav", "title"] },
        ],
        tests: [
          {
            kind: "isolation",
            path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
            subjects: ["listNotesQuery", "createNoteCommand"],
          },
        ],
      }).stdout,
    ).toBe(
      [
        "created src/features/notes/module.ts",
        "",
        "Skipped:",
        "  src/features/notes/i18n/en.json: key nav already has other text",
        "",
        "Translate these keys:",
        "  src/features/notes/i18n/pl.json: nav, title",
        "",
        "Next steps:",
        "  npx prisma migrate dev --name add-notes",
        "",
        "Tests for the test-writer:",
        "  isolation src/features/notes/services/__tests__/notes-isolation.integration.test.ts: listNotesQuery, createNoteCommand",
        "",
      ].join("\n"),
    );
  });
});

describe("jsonReport", () => {
  it("prints one line with ok, dryRun and every list", () => {
    const output = jsonReport(written);
    expect(output.trimEnd().includes("\n")).toBe(false);
    expect(JSON.parse(output)).toEqual({
      ok: true,
      dryRun: false,
      created: ["src/features/notes/thing.ts"],
      updated: [".gato/state.json"],
      skipped: [],
      toTranslate: [],
      nextSteps: [],
      tests: [],
    });
  });

  it("keeps skipped, toTranslate and tests as objects", () => {
    expect(JSON.parse(jsonReport({ ...detailed, dryRun: true }))).toEqual({
      ok: true,
      dryRun: true,
      created: ["src/features/notes/module.ts"],
      updated: [],
      skipped: [
        {
          path: "src/features/notes/i18n/en.json",
          reason: "key nav already has other text",
        },
      ],
      toTranslate: [{ path: "src/features/notes/i18n/pl.json", keys: ["nav"] }],
      nextSteps: ["npx prisma migrate dev --name add-notes"],
      tests: [
        {
          kind: "isolation",
          path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
          subjects: ["listNotesQuery"],
        },
      ],
    });
  });

  it("prints a refusal as ok false with its problems", () => {
    const output = jsonReport({
      ok: false,
      problems: ["File exists: src/features/notes/thing.ts"],
    });
    expect(output.trimEnd().includes("\n")).toBe(false);
    expect(JSON.parse(output)).toEqual({
      ok: false,
      problems: ["File exists: src/features/notes/thing.ts"],
    });
  });
});
