import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  allowedEntrySource,
  criticalPrefixSource,
  legacyAllowlistSource,
  strykerBreakSource,
  type Candidate,
  type RatchetInput,
} from "../ratchet/sources";
import { rankCandidates } from "../ratchet/pick";

type JsonFile = {
  thresholds: { break: number };
  allowed: unknown[];
  critical: string[];
  mutate: string[];
  strykerBreak: number;
  allowedPerFile: Record<string, number>;
  legacyAllowlist: string[];
};

const directories: string[] = [];

afterEach(() => {
  for (const dir of directories.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function entry(file: string, mutator: string, reason: string) {
  return { file, mutator, original: "a", replacement: "b", reason };
}

const entries = [
  entry("src/a/x.ts", "StringLiteral", "equivalent: one"),
  entry("src/a/x.ts", "BooleanLiteral", "equivalent: two"),
  entry("src/b/y.ts", "ConditionalExpression", "equivalent: three"),
];

const baseGate = {
  critical: ["src/a/"],
  allowed: entries,
};

const baseFloor = {
  strykerBreak: 75,
  critical: ["src/a/"],
  allowedPerFile: { "src/a/x.ts": 2, "src/b/y.ts": 1 },
  legacyAllowlist: ["docs/plans", "kit", "docs/notes"],
};

const legacyNamesSource = `export const ALLOWLIST: AllowEntry[] = [
  { path: "docs/plans", kind: "directory", reason: "historical plans" },
  {
    path: "kit",
    kind: "directory",
    reason: "compatibility stubs for old CLIs",
  },
  { path: "docs/notes", kind: "directory", reason: "historical notes" },
];
`;

function fixture(
  overrides: {
    gate?: unknown;
    floor?: unknown;
    breakValue?: number;
  } = {},
): string {
  const dir = mkdtempSync(path.join(tmpdir(), "ratchet-sources-"));
  directories.push(dir);
  const files: Record<string, string> = {
    "mutation-gate.json": `${JSON.stringify(overrides.gate ?? baseGate, null, 2)}\n`,
    "ratchet-floor.json": `${JSON.stringify(overrides.floor ?? baseFloor, null, 2)}\n`,
    "stryker.config.json": `${JSON.stringify(
      {
        mutate: ["src/**/*.ts"],
        thresholds: { high: 85, low: 75, break: overrides.breakValue ?? 75 },
      },
      null,
      2,
    )}\n`,
    "scripts/gato/legacy-names.ts": legacyNamesSource,
  };
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

function readJson(root: string, name: string): JsonFile {
  return JSON.parse(readFileSync(path.join(root, name)).toString());
}

function inputFor(
  root: string,
  extra: Partial<RatchetInput> = {},
): RatchetInput {
  return {
    root,
    gate: readJson(root, "mutation-gate.json"),
    strykerBreak: readJson(root, "stryker.config.json").thresholds.break,
    legacyAllowlist: baseFloor.legacyAllowlist,
    ...extra,
  };
}

function pick(candidates: Candidate[], id: string): Candidate {
  const found = candidates.find((candidate) => candidate.id === id);
  if (!found) {
    throw new Error(`no candidate ${id}`);
  }
  return found;
}

describe("allowedEntrySource.candidates", () => {
  const gate = {
    critical: [],
    allowed: [
      entry(
        "src/shared/lib/auth/org-context.ts",
        "StringLiteral",
        "equivalent: x",
      ),
      entry(
        "src/shared/lib/timezone/timezone.ts",
        "BooleanLiteral",
        "killable",
      ),
      entry(
        "src/shared/lib/tenant-scope/guard.ts",
        "StringLiteral",
        "covered by a new test",
      ),
      entry(
        "packages/crypto/src/key.ts",
        "StringLiteral",
        "covered by a new test",
      ),
    ],
  };

  const candidates = allowedEntrySource.candidates({
    root: ".",
    gate,
    strykerBreak: 75,
    legacyAllowlist: [],
  });

  it("marks an equivalent entry as not killable and an auth file as security sensitive", () => {
    const auth = pick(
      candidates,
      "allowed:src/shared/lib/auth/org-context.ts:StringLiteral",
    );
    expect(auth.killable).toBe(false);
    expect(auth.securitySensitive).toBe(true);
  });

  it("marks a killable entry in an ordinary file as killable and not security sensitive", () => {
    const timezone = pick(
      candidates,
      "allowed:src/shared/lib/timezone/timezone.ts:BooleanLiteral",
    );
    expect(timezone.killable).toBe(true);
    expect(timezone.securitySensitive).toBe(false);
  });

  it("marks tenant-scope and crypto files as security sensitive", () => {
    expect(
      pick(
        candidates,
        "allowed:src/shared/lib/tenant-scope/guard.ts:StringLiteral",
      ).securitySensitive,
    ).toBe(true);
    expect(
      pick(candidates, "allowed:packages/crypto/src/key.ts:StringLiteral")
        .securitySensitive,
    ).toBe(true);
  });

  it("returns one candidate per allowed entry", () => {
    expect(candidates).toHaveLength(4);
  });

  it("returns no candidates for a gate without allowed entries", () => {
    expect(
      allowedEntrySource.candidates({
        root: ".",
        gate: { critical: [], allowed: [] },
        strykerBreak: 75,
        legacyAllowlist: [],
      }),
    ).toEqual([]);
  });
});

describe("allowedEntrySource.apply", () => {
  it("removes exactly the chosen entry and leaves the others unchanged", () => {
    const root = fixture();
    const chosen = pick(
      allowedEntrySource.candidates(inputFor(root)),
      "allowed:src/a/x.ts:BooleanLiteral",
    );
    allowedEntrySource.apply(chosen, root);
    const gate = readJson(root, "mutation-gate.json");
    expect(gate.allowed).toEqual([entries[0], entries[2]]);
    expect(gate.critical).toEqual(["src/a/"]);
  });

  it("lowers the file count in the floor and leaves other files alone", () => {
    const root = fixture();
    const chosen = pick(
      allowedEntrySource.candidates(inputFor(root)),
      "allowed:src/a/x.ts:BooleanLiteral",
    );
    allowedEntrySource.apply(chosen, root);
    const floor = readJson(root, "ratchet-floor.json");
    expect(floor.allowedPerFile["src/a/x.ts"]).toBe(1);
    expect(floor.allowedPerFile["src/b/y.ts"]).toBe(1);
    expect(floor.strykerBreak).toBe(75);
    expect(floor.critical).toEqual(["src/a/"]);
    expect(floor.legacyAllowlist).toEqual(baseFloor.legacyAllowlist);
  });

  it("removes the last entry of a file from the floor count", () => {
    const root = fixture();
    const chosen = pick(
      allowedEntrySource.candidates(inputFor(root)),
      "allowed:src/b/y.ts:ConditionalExpression",
    );
    allowedEntrySource.apply(chosen, root);
    const floor = readJson(root, "ratchet-floor.json");
    expect(floor.allowedPerFile["src/b/y.ts"] ?? 0).toBe(0);
    expect(readJson(root, "mutation-gate.json").allowed).toEqual([
      entries[0],
      entries[1],
    ]);
  });

  it("never adds an entry to the gate", () => {
    const root = fixture();
    const chosen = pick(
      allowedEntrySource.candidates(inputFor(root)),
      "allowed:src/a/x.ts:StringLiteral",
    );
    allowedEntrySource.apply(chosen, root);
    const remaining = readJson(root, "mutation-gate.json").allowed;
    expect(remaining).toHaveLength(2);
    for (const item of remaining) {
      expect(entries).toContainEqual(item);
    }
  });
});

describe("criticalPrefixSource.apply", () => {
  const chosen: Candidate = {
    source: "critical",
    id: "critical:src/features/foo/services/",
    label: "critical src/features/foo/services/",
    cost: 1,
    ageDays: 0,
    killable: true,
    securitySensitive: false,
  };

  it("adds the prefix to the gate and the floor", () => {
    const root = fixture();
    criticalPrefixSource.apply(chosen, root);
    expect(readJson(root, "mutation-gate.json").critical).toEqual([
      "src/a/",
      "src/features/foo/services/",
    ]);
    expect(readJson(root, "ratchet-floor.json").critical).toEqual([
      "src/a/",
      "src/features/foo/services/",
    ]);
  });

  it("adds the prefix once when applied twice", () => {
    const root = fixture();
    criticalPrefixSource.apply(chosen, root);
    criticalPrefixSource.apply(chosen, root);
    expect(readJson(root, "mutation-gate.json").critical).toEqual([
      "src/a/",
      "src/features/foo/services/",
    ]);
    expect(readJson(root, "ratchet-floor.json").critical).toEqual([
      "src/a/",
      "src/features/foo/services/",
    ]);
  });

  it("does not touch the allowed entries", () => {
    const root = fixture();
    criticalPrefixSource.apply(chosen, root);
    expect(readJson(root, "mutation-gate.json").allowed).toEqual(entries);
    expect(readJson(root, "ratchet-floor.json").allowedPerFile).toEqual(
      baseFloor.allowedPerFile,
    );
  });
});

describe("strykerBreakSource.candidates", () => {
  const fresh = {
    generatedAt: "2026-12-07T10:00:00Z",
    sourcesChangedAt: "2026-12-06T10:00:00Z",
  };

  it("proposes raising the break by one when the score is 78.4", () => {
    const candidates = strykerBreakSource.candidates({
      root: ".",
      gate: baseGate,
      strykerBreak: 75,
      legacyAllowlist: [],
      report: { score: 78.4, ...fresh },
    });
    expect(candidates.map((candidate) => candidate.label)).toEqual([
      "break 75 -> 76",
    ]);
  });

  it("proposes nothing when the score is 77.9", () => {
    expect(
      strykerBreakSource.candidates({
        root: ".",
        gate: baseGate,
        strykerBreak: 75,
        legacyAllowlist: [],
        report: { score: 77.9, ...fresh },
      }),
    ).toEqual([]);
  });

  it("proposes a raise when the score is exactly break plus 3", () => {
    expect(
      strykerBreakSource.candidates({
        root: ".",
        gate: baseGate,
        strykerBreak: 75,
        legacyAllowlist: [],
        report: { score: 78, ...fresh },
      }),
    ).toHaveLength(1);
  });

  it("throws when the report is older than the newest source change", () => {
    expect(() =>
      strykerBreakSource.candidates({
        root: ".",
        gate: baseGate,
        strykerBreak: 75,
        legacyAllowlist: [],
        report: {
          score: 90,
          generatedAt: "2026-12-05T10:00:00Z",
          sourcesChangedAt: "2026-12-06T10:00:00Z",
        },
      }),
    ).toThrow(/stale mutation report/);
  });
});

describe("strykerBreakSource.apply", () => {
  function raiseCandidate(): Candidate {
    return pick(
      strykerBreakSource.candidates({
        root: ".",
        gate: baseGate,
        strykerBreak: 75,
        legacyAllowlist: [],
        report: {
          score: 78.4,
          generatedAt: "2026-12-07T10:00:00Z",
          sourcesChangedAt: "2026-12-06T10:00:00Z",
        },
      }),
      strykerBreakSource.candidates({
        root: ".",
        gate: baseGate,
        strykerBreak: 75,
        legacyAllowlist: [],
        report: {
          score: 78.4,
          generatedAt: "2026-12-07T10:00:00Z",
          sourcesChangedAt: "2026-12-06T10:00:00Z",
        },
      })[0].id,
    );
  }

  it("writes the raised break to the config and the floor", () => {
    const root = fixture();
    strykerBreakSource.apply(raiseCandidate(), root);
    const config = readJson(root, "stryker.config.json");
    expect(config.thresholds).toEqual({ high: 85, low: 75, break: 76 });
    expect(config.mutate).toEqual(["src/**/*.ts"]);
    expect(readJson(root, "ratchet-floor.json").strykerBreak).toBe(76);
  });

  it("throws would loosen and writes nothing when the config is already higher", () => {
    const root = fixture({ breakValue: 80 });
    expect(() => strykerBreakSource.apply(raiseCandidate(), root)).toThrow(
      /would loosen/,
    );
    expect(readJson(root, "stryker.config.json").thresholds.break).toBe(80);
    expect(readJson(root, "ratchet-floor.json").strykerBreak).toBe(75);
  });

  it("throws would loosen when the target equals nothing higher than the current break", () => {
    const root = fixture({ breakValue: 76 });
    expect(() => strykerBreakSource.apply(raiseCandidate(), root)).toThrow(
      /would loosen/,
    );
  });
});

describe("legacyAllowlistSource.apply", () => {
  it("removes a multi-line object from ALLOWLIST and the path from the floor", () => {
    const root = fixture();
    const chosen = pick(
      legacyAllowlistSource.candidates(inputFor(root)),
      "legacy:kit",
    );
    legacyAllowlistSource.apply(chosen, root);
    const text = readFileSync(
      path.join(root, "scripts/gato/legacy-names.ts"),
    ).toString();
    expect(text).not.toContain('path: "kit"');
    expect(text).not.toContain("compatibility stubs");
    expect(text).toContain('path: "docs/plans"');
    expect(text).toContain('path: "docs/notes"');
    expect(readJson(root, "ratchet-floor.json").legacyAllowlist).toEqual([
      "docs/plans",
      "docs/notes",
    ]);
  });

  it("removes a single-line object and keeps the others", () => {
    const root = fixture();
    const chosen = pick(
      legacyAllowlistSource.candidates(inputFor(root)),
      "legacy:docs/plans",
    );
    legacyAllowlistSource.apply(chosen, root);
    const text = readFileSync(
      path.join(root, "scripts/gato/legacy-names.ts"),
    ).toString();
    expect(text).not.toContain("docs/plans");
    expect(text).toContain('path: "kit"');
    expect(text).toContain('path: "docs/notes"');
    expect(readJson(root, "ratchet-floor.json").legacyAllowlist).toEqual([
      "kit",
      "docs/notes",
    ]);
  });

  it("leaves the gate and the other floor fields unchanged", () => {
    const root = fixture();
    const chosen = pick(
      legacyAllowlistSource.candidates(inputFor(root)),
      "legacy:kit",
    );
    legacyAllowlistSource.apply(chosen, root);
    expect(readJson(root, "mutation-gate.json")).toEqual(baseGate);
    const floor = readJson(root, "ratchet-floor.json");
    expect(floor.strykerBreak).toBe(75);
    expect(floor.allowedPerFile).toEqual(baseFloor.allowedPerFile);
  });
});

describe("criticalPrefixSource.candidates", () => {
  const input = (mutateFiles: { path: string; mutants: number }[]) => ({
    root: ".",
    gate: { critical: ["src/a/", "scripts/lib/x.ts"], allowed: [] },
    strykerBreak: 75,
    legacyAllowlist: [],
    mutateFiles,
  });

  it("proposes mutated files not covered by a critical prefix, with the mutant count as cost", () => {
    const candidates = criticalPrefixSource.candidates(
      input([
        { path: "src/b/big.ts", mutants: 9 },
        { path: "src/b/small.ts", mutants: 2 },
      ]),
    );
    expect(
      candidates
        .map((candidate) => [candidate.id, candidate.cost])
        .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
    ).toEqual([
      ["critical:src/b/big.ts", 9],
      ["critical:src/b/small.ts", 2],
    ]);
  });

  it("omits files under an existing prefix or equal to an existing file prefix", () => {
    const candidates = criticalPrefixSource.candidates(
      input([
        { path: "src/a/covered.ts", mutants: 1 },
        { path: "scripts/lib/x.ts", mutants: 1 },
        { path: "src/b/open.ts", mutants: 1 },
      ]),
    );
    expect(candidates.map((candidate) => candidate.id)).toEqual([
      "critical:src/b/open.ts",
    ]);
  });

  it("does not treat a path sharing only the first characters as covered", () => {
    const candidates = criticalPrefixSource.candidates(
      input([{ path: "src/ab/x.ts", mutants: 1 }]),
    );
    expect(candidates.map((candidate) => candidate.id)).toEqual([
      "critical:src/ab/x.ts",
    ]);
  });

  it("marks candidates as killable and security sensitive only under security paths", () => {
    const candidates = criticalPrefixSource.candidates(
      input([
        { path: "src/shared/lib/auth/new.ts", mutants: 1 },
        { path: "src/b/plain.ts", mutants: 1 },
      ]),
    );
    const byId = Object.fromEntries(
      candidates.map((candidate) => [candidate.id, candidate]),
    );
    expect(byId["critical:src/shared/lib/auth/new.ts"].securitySensitive).toBe(
      true,
    );
    expect(byId["critical:src/b/plain.ts"].securitySensitive).toBe(false);
    expect(byId["critical:src/b/plain.ts"].killable).toBe(true);
  });

  it("returns nothing when no mutated file is uncovered or none is given", () => {
    expect(criticalPrefixSource.candidates(input([]))).toEqual([]);
    expect(
      criticalPrefixSource.candidates(
        input([{ path: "src/a/covered.ts", mutants: 4 }]),
      ),
    ).toEqual([]);
  });
});

describe("allowedEntrySource.candidates age", () => {
  const gate = {
    critical: [],
    allowed: [
      entry("src/a/x.ts", "StringLiteral", "covered by a new test"),
      entry("src/a/x.ts", "BooleanLiteral", "covered by a new test"),
      entry("src/a/x.ts", "ObjectLiteral", "covered by a new test"),
    ],
  };
  const dates: Record<string, string> = {
    StringLiteral: "2026-12-01",
    BooleanLiteral: "2026-11-07",
  };
  const candidates = allowedEntrySource.candidates({
    root: ".",
    gate,
    strykerBreak: 75,
    legacyAllowlist: [],
    today: "2026-12-07",
    entryDate: (item) => dates[item.mutator],
  });

  it("derives ageDays from the injected git date of the entry", () => {
    expect(pick(candidates, "allowed:src/a/x.ts:StringLiteral").ageDays).toBe(
      6,
    );
    expect(pick(candidates, "allowed:src/a/x.ts:BooleanLiteral").ageDays).toBe(
      30,
    );
  });

  it("uses zero age when the date is unknown", () => {
    expect(pick(candidates, "allowed:src/a/x.ts:ObjectLiteral").ageDays).toBe(
      0,
    );
  });

  it("ranks the oldest entry first among otherwise equal entries", () => {
    expect(rankCandidates(candidates).map((candidate) => candidate.id)).toEqual(
      [
        "allowed:src/a/x.ts:BooleanLiteral",
        "allowed:src/a/x.ts:StringLiteral",
        "allowed:src/a/x.ts:ObjectLiteral",
      ],
    );
  });
});
