import {
  mkdirSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Candidate } from "../ratchet/sources";
import { nextSteps, runRatchet, scoreOf } from "../ratchet/run";

const directories: string[] = [];

afterEach(() => {
  for (const dir of directories.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

type Mutants = Record<string, string[]>;

function reportOf(files: Mutants) {
  return {
    files: Object.fromEntries(
      Object.entries(files).map(([name, statuses]) => [
        name,
        { mutants: statuses.map((status) => ({ status })) },
      ]),
    ),
  };
}

function repeat(status: string, count: number): string[] {
  return Array.from({ length: count }, () => status);
}

function candidate(source: string, id: string): Candidate {
  return {
    source,
    id,
    label: id,
    cost: 1,
    ageDays: 0,
    killable: true,
    securitySensitive: false,
  };
}

function fixture(
  options: {
    report?: Mutants;
    reportAt?: Date;
    skip?: string;
    withoutMutate?: boolean;
  } = {},
): string {
  const dir = mkdtempSync(path.join(tmpdir(), "ratchet-core-"));
  directories.push(dir);
  const files: Record<string, string> = {
    "mutation-gate.json": JSON.stringify({
      critical: ["src/a/"],
      allowed: [
        {
          file: "src/a/x.ts",
          mutator: "StringLiteral",
          original: "a",
          replacement: "b",
          reason: "covered by a new test",
        },
      ],
    }),
    "ratchet-floor.json": JSON.stringify({
      strykerBreak: 75,
      critical: ["src/a/"],
      allowedPerFile: { "src/a/x.ts": 1 },
      legacyAllowlist: [],
    }),
    "stryker.config.json": JSON.stringify(
      options.withoutMutate
        ? { thresholds: { break: 75 } }
        : { mutate: ["src/**/*.ts"], thresholds: { break: 75 } },
    ),
  };
  if (options.report) {
    files["reports/mutation/mutation.json"] = JSON.stringify(
      reportOf(options.report),
    );
  }
  if (options.skip !== undefined) {
    files[".gato/ratchet-skip.json"] = options.skip;
  }
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  if (options.reportAt) {
    utimesSync(
      path.join(dir, "reports/mutation/mutation.json"),
      options.reportAt,
      options.reportAt,
    );
  }
  return dir;
}

function run(
  root: string,
  argv: string[],
  sourcesChangedAt: string | undefined = undefined,
) {
  const lines: string[] = [];
  const code = runRatchet(argv, {
    root,
    today: "2026-12-07",
    openRatchetPrs: () => 0,
    lastPrDate: () => undefined,
    sourcesChangedAt: () => sourcesChangedAt,
    write: (line: string) => lines.push(line),
  });
  return { code, lines };
}

describe("scoreOf", () => {
  it("is the share of killed and timed-out mutants among scored ones", () => {
    expect(
      scoreOf(reportOf({ "a.ts": ["Killed", "Killed", "Killed", "Survived"] })),
    ).toBe(75);
  });

  it("counts Timeout as killed and NoCoverage as scored but not killed", () => {
    expect(
      scoreOf(
        reportOf({ "a.ts": ["Timeout", "NoCoverage", "Killed", "Survived"] }),
      ),
    ).toBe(50);
  });

  it("excludes Ignored, CompileError and RuntimeError from the score", () => {
    expect(
      scoreOf(
        reportOf({
          "a.ts": ["Killed", "Ignored", "CompileError", "RuntimeError"],
          "b.ts": ["Survived", "Killed"],
        }),
      ),
    ).toBeCloseTo(66.6667, 3);
  });

  it("is zero for an empty report or one with only unscored mutants", () => {
    expect(scoreOf(reportOf({}))).toBe(0);
    expect(scoreOf(reportOf({ "a.ts": ["Ignored", "CompileError"] }))).toBe(0);
  });
});

describe("nextSteps", () => {
  it("names the per-file mutation run, the gate and verify for an allowed entry", () => {
    expect(
      nextSteps(candidate("allowed", "allowed:src/a/x.ts:StringLiteral")),
    ).toEqual([
      "npm run test:mutation:task -- src/a/x.ts --all-lines",
      "npm run test:mutation:gate",
      "npm run verify",
    ]);
  });

  it("names the legacy names test first for a legacy entry", () => {
    expect(nextSteps(candidate("legacy", "legacy:kit"))).toEqual([
      "npm run test -- scripts/gato/__tests__/no-legacy-names.test.ts",
      "npm run test:mutation:gate",
      "npm run verify",
    ]);
  });

  it("names only the gate and verify for critical and break candidates", () => {
    const expected = ["npm run test:mutation:gate", "npm run verify"];
    expect(nextSteps(candidate("critical", "critical:src/b/x.ts"))).toEqual(
      expected,
    );
    expect(nextSteps(candidate("break", "break:76"))).toEqual(expected);
  });
});

describe("runRatchet printed output", () => {
  it("prints the next lines after a dry-print of an allowed item", () => {
    const root = fixture();
    expect(
      run(root, ["--item", "allowed:src/a/x.ts:StringLiteral", "--dry-print"]),
    ).toEqual({
      code: 0,
      lines: [
        "would apply allowed:src/a/x.ts:StringLiteral",
        "next: npm run test:mutation:task -- src/a/x.ts --all-lines",
        "next: npm run test:mutation:gate",
        "next: npm run verify",
      ],
    });
  });

  it("prints the legacy test as the first next line for a legacy item", () => {
    const root = fixture();
    expect(run(root, ["--item", "legacy:docs/plans", "--dry-print"])).toEqual({
      code: 0,
      lines: [
        "would apply legacy:docs/plans",
        "next: npm run test -- scripts/gato/__tests__/no-legacy-names.test.ts",
        "next: npm run test:mutation:gate",
        "next: npm run verify",
      ],
    });
  });

  it("lists candidates as id, tab, label", () => {
    const root = fixture();
    expect(run(root, ["--list"]).lines).toContain(
      "allowed:src/a/x.ts:StringLiteral\tallowed src/a/x.ts StringLiteral",
    );
  });

  it("exits 1 with a message for an unknown item", () => {
    const root = fixture();
    expect(run(root, ["--item", "nope"])).toEqual({
      code: 1,
      lines: ["no ratchet candidate nope"],
    });
  });

  it("exits 1 with the file name for a corrupt skip file", () => {
    const root = fixture({ skip: "{" });
    const result = run(root, ["--list"]);
    expect(result.code).toBe(1);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatch(/^Invalid \.gato\/ratchet-skip\.json: /);
  });
});

describe("runRatchet report loading", () => {
  const fresh = new Date("2026-12-07T10:00:00Z");
  const changed = "2026-12-06T10:00:00Z";

  it("lists a break candidate when the report score is at least break plus 3", () => {
    const root = fixture({
      report: {
        "src/a/x.ts": [...repeat("Killed", 8), ...repeat("Survived", 2)],
      },
      reportAt: fresh,
    });
    expect(run(root, ["--list"], changed).lines).toContain(
      "break:76\tbreak 75 -> 76",
    );
  });

  it("lists no break candidate just under the headroom", () => {
    const root = fixture({
      report: {
        "src/a/x.ts": [...repeat("Killed", 779), ...repeat("Survived", 221)],
      },
      reportAt: fresh,
    });
    const lines = run(root, ["--list"], changed).lines;
    expect(lines.some((line) => line.startsWith("break:"))).toBe(false);
  });

  it("fails with the stale message when the report is older than the sources", () => {
    const root = fixture({
      report: { "src/a/x.ts": repeat("Killed", 10) },
      reportAt: new Date("2026-12-05T10:00:00Z"),
    });
    expect(run(root, ["--list"], changed)).toEqual({
      code: 1,
      lines: ["stale mutation report: rerun npm run test:mutation first"],
    });
  });

  it("does not call the report stale when no source change is known", () => {
    const root = fixture({
      report: { "src/a/x.ts": repeat("Killed", 10) },
      reportAt: new Date("2026-12-05T10:00:00Z"),
    });
    expect(run(root, ["--list"], undefined).code).toBe(0);
  });

  it("passes the mutate globs to the source-change lookup", () => {
    const root = fixture({
      report: { "src/a/x.ts": repeat("Killed", 10) },
      reportAt: fresh,
    });
    let seen: string[] = [];
    runRatchet(["--list"], {
      root,
      today: "2026-12-07",
      openRatchetPrs: () => 0,
      lastPrDate: () => undefined,
      sourcesChangedAt: (mutate: string[]) => {
        seen = mutate;
        return changed;
      },
      write: () => undefined,
    });
    expect(seen).toEqual(["src/**/*.ts"]);
  });

  it("lists uncovered report files as critical candidates", () => {
    const root = fixture({
      report: {
        "src/a/x.ts": repeat("Killed", 3),
        "src/b/y.ts": repeat("Killed", 4),
      },
      reportAt: fresh,
    });
    const lines = run(root, ["--list"], changed).lines;
    expect(lines).toContain("critical:src/b/y.ts\tcritical src/b/y.ts");
    expect(lines.some((line) => line.startsWith("critical:src/a/"))).toBe(
      false,
    );
  });

  it("lists no break or critical candidates without a report", () => {
    const root = fixture();
    const lines = run(root, ["--list"]).lines;
    expect(
      lines.filter(
        (line) => line.startsWith("break:") || line.startsWith("critical:"),
      ),
    ).toEqual([]);
  });
});

describe("runRatchet applying items for real", () => {
  const fresh = new Date("2026-12-07T10:00:00Z");
  const changed = "2026-12-06T10:00:00Z";
  const report = {
    "src/a/x.ts": [...repeat("Killed", 8), ...repeat("Survived", 2)],
    "src/b/y.ts": repeat("Killed", 4),
  };

  function json(root: string, name: string) {
    return JSON.parse(readFileSync(path.join(root, name)).toString());
  }

  it("applies a break item to the stryker config and the floor", () => {
    const root = fixture({ report, reportAt: fresh });
    expect(run(root, ["--item", "break:76"], changed)).toEqual({
      code: 0,
      lines: [
        "applied break:76",
        "next: npm run test:mutation:gate",
        "next: npm run verify",
      ],
    });
    expect(json(root, "stryker.config.json").thresholds.break).toBe(76);
    expect(json(root, "ratchet-floor.json").strykerBreak).toBe(76);
    expect(json(root, "mutation-gate.json").critical).toEqual(["src/a/"]);
  });

  it("applies a critical item to the gate and the floor only", () => {
    const root = fixture({ report, reportAt: fresh });
    expect(run(root, ["--item", "critical:src/b/y.ts"], changed).code).toBe(0);
    expect(json(root, "mutation-gate.json").critical).toEqual([
      "src/a/",
      "src/b/y.ts",
    ]);
    expect(json(root, "ratchet-floor.json").critical).toEqual([
      "src/a/",
      "src/b/y.ts",
    ]);
    expect(json(root, "stryker.config.json").thresholds.break).toBe(75);
  });

  it("applies an allowed item by removing it from the gate", () => {
    const root = fixture();
    expect(run(root, ["--item", "allowed:src/a/x.ts:StringLiteral"]).code).toBe(
      0,
    );
    expect(json(root, "mutation-gate.json").allowed).toEqual([]);
    expect(json(root, "ratchet-floor.json").allowedPerFile).toEqual({});
  });

  it("looks up source changes with an empty mutate list when the config has none", () => {
    const root = fixture({
      report: { "src/a/x.ts": repeat("Killed", 10) },
      reportAt: fresh,
      withoutMutate: true,
    });
    const seen: string[][] = [];
    const code = runRatchet(["--list"], {
      root,
      today: "2026-12-07",
      openRatchetPrs: () => 0,
      lastPrDate: () => undefined,
      sourcesChangedAt: (mutate: string[]) => {
        seen.push(mutate);
        return changed;
      },
      write: () => undefined,
    });
    expect(code).toBe(0);
    expect(seen).toEqual([[]]);
  });
});
