import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import type { SkipFile } from "../ratchet/brakes";
import {
  classifyReason,
  excludeSkipped,
  rankCandidates,
} from "../ratchet/pick";
import type { Candidate } from "../ratchet/sources";

function candidate(id: string, overrides: Partial<Candidate> = {}): Candidate {
  return {
    source: "allowed",
    id,
    label: id,
    cost: 1,
    ageDays: 0,
    killable: true,
    securitySensitive: false,
    ...overrides,
  };
}

const candidateArbitrary = fc.record({
  cost: fc.integer({ min: 0, max: 5 }),
  ageDays: fc.integer({ min: 0, max: 5 }),
  killable: fc.boolean(),
  securitySensitive: fc.boolean(),
});

const candidateListArbitrary = fc
  .array(candidateArbitrary, { maxLength: 12 })
  .map((items) => items.map((item, index) => candidate(`c${index}`, item)));

describe("classifyReason", () => {
  it("classifies an equivalent-mutant reason", () => {
    expect(
      classifyReason("equivalent: the query result is only checked for null"),
    ).toBe("equivalent");
  });

  it("classifies a log-only reason", () => {
    expect(classifyReason("log only: the log text is not a contract")).toBe(
      "log",
    );
  });

  it("classifies a config-constant reason", () => {
    expect(classifyReason("deliberate config constant")).toBe("config");
  });

  it("treats any other reason as killable", () => {
    expect(classifyReason("covered by a new test")).toBe("killable");
  });

  it("treats an empty reason as killable", () => {
    expect(classifyReason("")).toBe("killable");
  });
});

describe("rankCandidates", () => {
  it("puts killable candidates before non-killable ones regardless of cost", () => {
    const ranked = rankCandidates([
      candidate("a", { killable: false, cost: 1 }),
      candidate("b", { killable: true, cost: 9 }),
      candidate("c", { killable: true, cost: 2 }),
    ]);
    expect(ranked.map((item) => item.id)).toEqual(["c", "b", "a"]);
  });

  it("puts a security-sensitive candidate first when everything else ties", () => {
    const ranked = rankCandidates([
      candidate("t", { securitySensitive: false }),
      candidate("s", { securitySensitive: true }),
    ]);
    expect(ranked.map((item) => item.id)).toEqual(["s", "t"]);
  });

  it("puts a security-sensitive candidate before a cheaper ordinary one", () => {
    const ranked = rankCandidates([
      candidate("cheap", { cost: 1 }),
      candidate("auth", { cost: 50, securitySensitive: true }),
    ]);
    expect(ranked.map((item) => item.id)).toEqual(["auth", "cheap"]);
  });

  it("puts the older candidate first when everything else ties", () => {
    const ranked = rankCandidates([
      candidate("new", { ageDays: 3 }),
      candidate("old", { ageDays: 400 }),
    ]);
    expect(ranked.map((item) => item.id)).toEqual(["old", "new"]);
  });

  it("prefers lower cost over age", () => {
    const ranked = rankCandidates([
      candidate("old-costly", { cost: 5, ageDays: 900 }),
      candidate("new-cheap", { cost: 2, ageDays: 1 }),
    ]);
    expect(ranked.map((item) => item.id)).toEqual(["new-cheap", "old-costly"]);
  });

  it("returns an empty list for no candidates", () => {
    expect(rankCandidates([])).toEqual([]);
  });

  it("does not mutate its input", () => {
    const input = [
      candidate("a", { killable: false }),
      candidate("b", { killable: true }),
    ];
    rankCandidates(input);
    expect(input.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("keeps the input order for fully tied candidates", () => {
    const ranked = rankCandidates([
      candidate("z"),
      candidate("m"),
      candidate("a"),
    ]);
    expect(ranked.map((item) => item.id)).toEqual(["z", "m", "a"]);
  });

  test.prop([candidateListArbitrary])(
    "returns a permutation of its input",
    (items) => {
      const ranked = rankCandidates(items);
      expect(ranked.map((item) => item.id).sort()).toEqual(
        items.map((item) => item.id).sort(),
      );
    },
  );

  test.prop([candidateListArbitrary])("is idempotent", (items) => {
    const once = rankCandidates(items);
    expect(rankCandidates(once)).toEqual(once);
  });

  test.prop([candidateListArbitrary])(
    "lists every killable candidate before every non-killable one",
    (items) => {
      const flags = rankCandidates(items).map((item) => item.killable);
      const firstNonKillable = flags.indexOf(false);
      if (firstNonKillable >= 0) {
        expect(flags.slice(firstNonKillable)).not.toContain(true);
      }
    },
  );

  test.prop([candidateListArbitrary])(
    "lists security-sensitive killable candidates before ordinary killable ones",
    (items) => {
      const killable = rankCandidates(items).filter((item) => item.killable);
      const flags = killable.map((item) => item.securitySensitive);
      const firstOrdinary = flags.indexOf(false);
      if (firstOrdinary >= 0) {
        expect(flags.slice(firstOrdinary)).not.toContain(true);
      }
    },
  );

  test.prop([candidateListArbitrary, fc.infiniteStream(fc.nat())])(
    "gives the same ranking for any input order of candidates with distinct keys",
    (items, randoms) => {
      const distinct = items.map((item, index) => ({
        ...item,
        cost: index,
      }));
      const shuffled = [...distinct]
        .map((item) => ({ item, key: randoms.next().value as number }))
        .sort((left, right) => left.key - right.key)
        .map((entry) => entry.item);
      expect(rankCandidates(shuffled)).toEqual(rankCandidates(distinct));
    },
  );
});

describe("excludeSkipped", () => {
  const skip: SkipFile = {
    failures: { "allowed:src/a.ts:StringLiteral": 2 },
    skipped: ["allowed:src/a.ts:StringLiteral"],
  };

  it("omits a skipped candidate and keeps the rest in order", () => {
    const result = excludeSkipped(
      [
        candidate("allowed:src/a.ts:StringLiteral"),
        candidate("allowed:src/b.ts:StringLiteral"),
      ],
      skip,
    );
    expect(result.map((item) => item.id)).toEqual([
      "allowed:src/b.ts:StringLiteral",
    ]);
  });

  it("keeps a candidate that failed once but is not skipped", () => {
    const result = excludeSkipped([candidate("x")], {
      failures: { x: 1 },
      skipped: [],
    });
    expect(result.map((item) => item.id)).toEqual(["x"]);
  });

  it("returns every candidate for an empty skip file", () => {
    const result = excludeSkipped([candidate("x"), candidate("y")], {
      failures: {},
      skipped: [],
    });
    expect(result.map((item) => item.id)).toEqual(["x", "y"]);
  });
});

describe("classifyReason strictness", () => {
  it("does not treat a reason that merely mentions equivalent as equivalent", () => {
    expect(classifyReason("not equivalent: needs a test")).toBe("killable");
  });

  it("matches the equivalent prefix case-insensitively", () => {
    expect(classifyReason("Equivalent: x")).toBe("equivalent");
  });

  it("matches log and config as whole words only", () => {
    expect(classifyReason("blogger text")).toBe("killable");
    expect(classifyReason("reconfigured")).toBe("killable");
    expect(classifyReason("the log text is not a contract")).toBe("log");
    expect(classifyReason("a deliberate Config constant")).toBe("config");
  });
});
