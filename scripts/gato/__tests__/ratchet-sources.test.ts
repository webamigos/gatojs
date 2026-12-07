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

describe("candidate fields", () => {
  const empty = {
    root: ".",
    legacyAllowlist: [] as string[],
    strykerBreak: 75,
  };

  it("exposes the source ids in registry order", async () => {
    const { ratchetSources } = await import("../ratchet/sources");
    expect(ratchetSources.map((source) => source.id)).toEqual([
      "allowed",
      "critical",
      "break",
      "legacy",
    ]);
  });

  it("builds an allowed candidate with exact fields and the per-file count as cost", () => {
    const candidates = allowedEntrySource.candidates({
      ...empty,
      gate: {
        critical: [],
        allowed: [
          entry("src/shared/lib/auth/a.ts", "StringLiteral", "equivalent: q"),
          entry("src/shared/lib/auth/a.ts", "BooleanLiteral", "log only: q"),
          entry("src/b/solo.ts", "ObjectLiteral", "covered by a new test"),
        ],
      },
    });
    expect(candidates).toEqual([
      {
        source: "allowed",
        id: "allowed:src/shared/lib/auth/a.ts:StringLiteral",
        label: "allowed src/shared/lib/auth/a.ts StringLiteral",
        cost: 2,
        ageDays: 0,
        killable: false,
        securitySensitive: true,
      },
      {
        source: "allowed",
        id: "allowed:src/shared/lib/auth/a.ts:BooleanLiteral",
        label: "allowed src/shared/lib/auth/a.ts BooleanLiteral",
        cost: 2,
        ageDays: 0,
        killable: false,
        securitySensitive: true,
      },
      {
        source: "allowed",
        id: "allowed:src/b/solo.ts:ObjectLiteral",
        label: "allowed src/b/solo.ts ObjectLiteral",
        cost: 1,
        ageDays: 0,
        killable: true,
        securitySensitive: false,
      },
    ]);
  });

  it("builds a critical candidate with exact fields", () => {
    expect(
      criticalPrefixSource.candidates({
        ...empty,
        gate: { critical: [], allowed: [] },
        mutateFiles: [{ path: "src/b/big.ts", mutants: 9 }],
      }),
    ).toEqual([
      {
        source: "critical",
        id: "critical:src/b/big.ts",
        label: "critical src/b/big.ts",
        cost: 9,
        ageDays: 0,
        killable: true,
        securitySensitive: false,
      },
    ]);
  });

  it("builds a break candidate with exact fields and none without a report", () => {
    const gate = { critical: [], allowed: [] };
    expect(strykerBreakSource.candidates({ ...empty, gate })).toEqual([]);
    expect(
      strykerBreakSource.candidates({
        ...empty,
        gate,
        report: {
          score: 80,
          generatedAt: "2026-12-07T10:00:00Z",
          sourcesChangedAt: "2026-12-06T10:00:00Z",
        },
      }),
    ).toEqual([
      {
        source: "break",
        id: "break:76",
        label: "break 75 -> 76",
        cost: 1,
        ageDays: 0,
        killable: true,
        securitySensitive: false,
      },
    ]);
  });

  it("builds a legacy candidate with exact fields", () => {
    expect(
      legacyAllowlistSource.candidates({
        ...empty,
        gate: { critical: [], allowed: [] },
        legacyAllowlist: ["kit"],
      }),
    ).toEqual([
      {
        source: "legacy",
        id: "legacy:kit",
        label: "legacy allowlist kit",
        cost: 1,
        ageDays: 0,
        killable: true,
        securitySensitive: false,
      },
    ]);
  });

  it("does not throw when the report was generated exactly when the sources changed", () => {
    expect(
      strykerBreakSource.candidates({
        ...empty,
        gate: { critical: [], allowed: [] },
        report: {
          score: 80,
          generatedAt: "2026-12-06T10:00:00Z",
          sourcesChangedAt: "2026-12-06T10:00:00Z",
        },
      }),
    ).toHaveLength(1);
  });

  it("throws the exact stale message when the report is one second older", () => {
    expect(() =>
      strykerBreakSource.candidates({
        ...empty,
        gate: { critical: [], allowed: [] },
        report: {
          score: 80,
          generatedAt: "2026-12-06T09:59:59Z",
          sourcesChangedAt: "2026-12-06T10:00:00Z",
        },
      }),
    ).toThrow(/^stale mutation report: rerun npm run test:mutation first$/);
  });

  it("gives zero age to a future-dated entry and to a missing today", () => {
    const gate = {
      critical: [],
      allowed: [entry("src/a/x.ts", "StringLiteral", "covered")],
    };
    expect(
      allowedEntrySource.candidates({
        ...empty,
        gate,
        today: "2026-12-07",
        entryDate: () => "2026-12-10",
      })[0].ageDays,
    ).toBe(0);
    expect(
      allowedEntrySource.candidates({
        ...empty,
        gate,
        entryDate: () => "2026-11-07",
      })[0].ageDays,
    ).toBe(0);
  });
});

describe("security path detection", () => {
  const flagged = (file: string) =>
    allowedEntrySource.candidates({
      root: ".",
      strykerBreak: 75,
      legacyAllowlist: [],
      gate: { critical: [], allowed: [entry(file, "StringLiteral", "q")] },
    })[0].securitySensitive;

  it.each([
    "auth/x.ts",
    "src/auth",
    "src/shared/lib/auth/x.ts",
    "src/shared/lib/tenant-scope/x.ts",
    "packages/crypto/src/x.ts",
    "src/features/encryption/services/x.ts",
  ])("flags %s", (file) => {
    expect(flagged(file)).toBe(true);
  });

  it.each(["src/authz/x.ts", "src/myauth/x.ts", "src/b/x.ts", "authx/y.ts"])(
    "does not flag %s",
    (file) => {
      expect(flagged(file)).toBe(false);
    },
  );
});

describe("apply failures", () => {
  it("throws when the allowed entry is not in the gate", () => {
    const root = fixture();
    const missing: Candidate = {
      source: "allowed",
      id: "allowed:src/zzz.ts:StringLiteral",
      label: "x",
      cost: 1,
      ageDays: 0,
      killable: true,
      securitySensitive: false,
    };
    expect(() => allowedEntrySource.apply(missing, root)).toThrow(
      /^no allowed entry for allowed:src\/zzz\.ts:StringLiteral$/,
    );
    expect(readJson(root, "mutation-gate.json").allowed).toEqual(entries);
  });

  it("throws when the legacy object is not in ALLOWLIST", () => {
    const root = fixture();
    const missing: Candidate = {
      source: "legacy",
      id: "legacy:nope",
      label: "x",
      cost: 1,
      ageDays: 0,
      killable: true,
      securitySensitive: false,
    };
    expect(() => legacyAllowlistSource.apply(missing, root)).toThrow(
      /^no legacy allowlist object for nope$/,
    );
  });
});

describe("legacyAllowlistSource.apply exact text", () => {
  const original = `export const ALLOWLIST: AllowEntry[] = [
  { path: "a", kind: "directory", reason: "ra" },
  {
    path: "b",
    kind: "file",
    reason: "rb",
  },
  { path: "c", kind: "file", reason: "rc" },
];
`;

  function legacyFixture(source: string): string {
    const root = fixture({
      floor: { ...baseFloor, legacyAllowlist: ["a", "b", "c"] },
    });
    writeFileSync(path.join(root, "scripts/gato/legacy-names.ts"), source);
    return root;
  }

  function removed(id: string, source = original): string {
    const root = legacyFixture(source);
    legacyAllowlistSource.apply(
      {
        source: "legacy",
        id,
        label: id,
        cost: 1,
        ageDays: 0,
        killable: true,
        securitySensitive: false,
      },
      root,
    );
    return readFileSync(
      path.join(root, "scripts/gato/legacy-names.ts"),
    ).toString();
  }

  it("removes the first single-line entry", () => {
    expect(removed("legacy:a")).toBe(`export const ALLOWLIST: AllowEntry[] = [
  {
    path: "b",
    kind: "file",
    reason: "rb",
  },
  { path: "c", kind: "file", reason: "rc" },
];
`);
  });

  it("removes the middle multi-line entry", () => {
    expect(removed("legacy:b")).toBe(`export const ALLOWLIST: AllowEntry[] = [
  { path: "a", kind: "directory", reason: "ra" },
  { path: "c", kind: "file", reason: "rc" },
];
`);
  });

  it("removes the last entry", () => {
    expect(removed("legacy:c")).toBe(`export const ALLOWLIST: AllowEntry[] = [
  { path: "a", kind: "directory", reason: "ra" },
  {
    path: "b",
    kind: "file",
    reason: "rb",
  },
];
`);
  });

  it("removes an entry that has no trailing comma", () => {
    const source = `export const ALLOWLIST: AllowEntry[] = [
  { path: "a", kind: "directory", reason: "ra" },
  { path: "z", kind: "file", reason: "rz" }
];
`;
    expect(removed("legacy:z", source))
      .toBe(`export const ALLOWLIST: AllowEntry[] = [
  { path: "a", kind: "directory", reason: "ra" },
];
`);
  });

  const head = "export const ALLOWLIST: AllowEntry[] = [\n";

  it("removes an object at offset zero of the text", () => {
    expect(removed("legacy:z", 'path: "z", kind: "file" },\nkeep\n')).toBe(
      "keep\n",
    );
  });

  it("keeps a blank line after an entry followed by a comma and a newline", () => {
    expect(removed("legacy:z", `${head}  { path: "z" },\n\n  keep\n];\n`)).toBe(
      `${head}\n  keep\n];\n`,
    );
  });

  it("keeps a blank line after an entry followed only by a newline", () => {
    expect(removed("legacy:z", `${head}  { path: "z" }\n\n  keep\n];\n`)).toBe(
      `${head}\n  keep\n];\n`,
    );
  });

  it("removes an entry followed by a comma and no newline", () => {
    expect(removed("legacy:z", `${head}  { path: "z" },keep];\n`)).toBe(
      `${head}keep];\n`,
    );
  });

  it("removes an entry followed by neither a comma nor a newline", () => {
    expect(removed("legacy:z", `${head}  { path: "z" }];\n`)).toBe(
      `${head}];\n`,
    );
  });

  it("removes the only entry", () => {
    const source = `export const ALLOWLIST: AllowEntry[] = [
  { path: "z", kind: "file", reason: "rz" },
];
`;
    expect(removed("legacy:z", source))
      .toBe(`export const ALLOWLIST: AllowEntry[] = [
];
`);
  });
});
