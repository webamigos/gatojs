import { fc, test } from "@fast-check/vitest";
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
  compareToFloor,
  FloorError,
  parseFloor,
  readCurrentState,
  tightenFloor,
} from "../ratchet/floor";

const floor = {
  strykerBreak: 75,
  critical: ["src/a/"],
  allowedPerFile: { "src/a/x.ts": 2 },
  legacyAllowlist: ["docs/plans"],
};

const directories: string[] = [];

afterEach(() => {
  for (const dir of directories.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixtureWith(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "ratchet-floor-"));
  directories.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

describe("compareToFloor", () => {
  it("returns no violations when the current state equals the floor", () => {
    expect(compareToFloor({ ...floor }, floor)).toEqual([]);
  });

  it("reports a stryker break below the floor", () => {
    expect(compareToFloor({ ...floor, strykerBreak: 74 }, floor)).toEqual([
      "stryker break 74 is below the floor 75",
    ]);
  });

  it("accepts a stryker break above the floor", () => {
    expect(compareToFloor({ ...floor, strykerBreak: 76 }, floor)).toEqual([]);
  });

  it("reports a critical prefix that is no longer covered", () => {
    expect(compareToFloor({ ...floor, critical: [] }, floor)).toEqual([
      "critical prefix src/a/ is no longer covered",
    ]);
  });

  it("does not treat a prefix sharing only the first characters as covering", () => {
    expect(compareToFloor({ ...floor, critical: ["src/ab/"] }, floor)).toEqual([
      "critical prefix src/a/ is no longer covered",
    ]);
  });

  it("accepts a parent prefix as covering a narrower floor prefix", () => {
    expect(
      compareToFloor(
        { ...floor, critical: ["src/a/"] },
        { ...floor, critical: ["src/a/b/"] },
      ),
    ).toEqual([]);
  });

  it("reports more allowed entries in a file than the floor allows", () => {
    expect(
      compareToFloor({ ...floor, allowedPerFile: { "src/a/x.ts": 3 } }, floor),
    ).toEqual(["src/a/x.ts has 3 allowed entries, the floor allows 2"]);
  });

  it("reports allowed entries in a file absent from the floor", () => {
    expect(
      compareToFloor(
        { ...floor, allowedPerFile: { "src/a/y.ts": 1 } },
        { ...floor, allowedPerFile: {} },
      ),
    ).toEqual(["src/a/y.ts has 1 allowed entries, the floor allows 0"]);
  });

  it("reports a legacy allowlist path missing from the floor", () => {
    expect(
      compareToFloor(
        { ...floor, legacyAllowlist: ["docs/plans", "docs/new"] },
        floor,
      ),
    ).toEqual(["legacy allowlist path docs/new is not in the floor"]);
  });

  it("returns no violations when the current state is stricter in every field", () => {
    const stricter = {
      strykerBreak: 80,
      critical: ["src/a/", "src/b/"],
      allowedPerFile: { "src/a/x.ts": 1 },
      legacyAllowlist: [],
    };
    expect(compareToFloor(stricter, floor)).toEqual([]);
  });

  it("reports every violated field together", () => {
    const looser = {
      strykerBreak: 70,
      critical: [],
      allowedPerFile: { "src/a/x.ts": 5 },
      legacyAllowlist: ["docs/plans", "docs/new"],
    };
    expect(compareToFloor(looser, floor)).toHaveLength(4);
  });

  test.prop([
    fc.integer({ min: 0, max: 100 }),
    fc.integer({ min: 0, max: 100 }),
  ])(
    "flags a stryker break exactly when it is below the floor",
    (current, floorBreak) => {
      const violations = compareToFloor(
        { ...floor, strykerBreak: current },
        { ...floor, strykerBreak: floorBreak },
      );
      expect(violations.length).toBe(current < floorBreak ? 1 : 0);
    },
  );

  test.prop([fc.integer({ min: 0, max: 50 }), fc.integer({ min: 0, max: 50 })])(
    "flags allowed entries exactly when the count exceeds the floor",
    (current, allowed) => {
      const violations = compareToFloor(
        { ...floor, allowedPerFile: { "src/a/x.ts": current } },
        { ...floor, allowedPerFile: { "src/a/x.ts": allowed } },
      );
      expect(violations.length).toBe(current > allowed ? 1 : 0);
    },
  );
});

describe("tightenFloor", () => {
  it("takes every stricter value from the current state", () => {
    const stricter = {
      strykerBreak: 80,
      critical: ["src/a/", "src/b/"],
      allowedPerFile: { "src/a/x.ts": 1 },
      legacyAllowlist: [],
    };
    expect(tightenFloor(floor, stricter)).toEqual({
      strykerBreak: 80,
      critical: ["src/a/", "src/b/"],
      allowedPerFile: { "src/a/x.ts": 1 },
      legacyAllowlist: [],
    });
  });

  it("keeps the floor stryker break when the current one is lower", () => {
    expect(tightenFloor(floor, { ...floor, strykerBreak: 74 })).toEqual(floor);
  });

  it("keeps the floor allowed count when the current one is higher", () => {
    expect(
      tightenFloor(floor, { ...floor, allowedPerFile: { "src/a/x.ts": 3 } })
        .allowedPerFile,
    ).toEqual({ "src/a/x.ts": 2 });
  });

  it("drops a file whose current allowed count is zero", () => {
    expect(
      tightenFloor(floor, { ...floor, allowedPerFile: {} }).allowedPerFile,
    ).toEqual({});
  });

  it("keeps a floor critical prefix the current state dropped", () => {
    expect(tightenFloor(floor, { ...floor, critical: [] }).critical).toEqual([
      "src/a/",
    ]);
  });

  it("does not add a legacy allowlist path the floor lacks", () => {
    expect(
      tightenFloor(floor, {
        ...floor,
        legacyAllowlist: ["docs/plans", "docs/new"],
      }).legacyAllowlist,
    ).toEqual(["docs/plans"]);
  });

  test.prop([
    fc.integer({ min: 0, max: 100 }),
    fc.integer({ min: 0, max: 100 }),
  ])("never lowers the stryker break", (current, floorBreak) => {
    const result = tightenFloor(
      { ...floor, strykerBreak: floorBreak },
      { ...floor, strykerBreak: current },
    );
    expect(result.strykerBreak).toBeGreaterThanOrEqual(floorBreak);
    expect(result.strykerBreak).toBe(Math.max(current, floorBreak));
  });
});

describe("parseFloor", () => {
  it("parses a valid floor", () => {
    expect(parseFloor(JSON.stringify(floor), "ratchet-floor.json")).toEqual(
      floor,
    );
  });

  it("throws FloorError on malformed JSON", () => {
    expect(() => parseFloor("{", "ratchet-floor.json")).toThrow(FloorError);
    expect(() => parseFloor("{", "ratchet-floor.json")).toThrow(
      /^Invalid ratchet-floor\.json:/,
    );
  });

  it("includes the JSON parse error text for malformed JSON", () => {
    expect(() => parseFloor("{", "ratchet-floor.json")).toThrow(/JSON/);
  });

  it("names the failing field in the schema error message", () => {
    expect(() =>
      parseFloor(
        JSON.stringify({ ...floor, strykerBreak: "75" }),
        "ratchet-floor.json",
      ),
    ).toThrow(/strykerBreak/);
  });

  it("throws FloorError when strykerBreak is a string", () => {
    expect(() =>
      parseFloor(
        JSON.stringify({ ...floor, strykerBreak: "75" }),
        "ratchet-floor.json",
      ),
    ).toThrow(FloorError);
  });

  it("throws FloorError when a field is missing", () => {
    expect(() =>
      parseFloor(JSON.stringify({ strykerBreak: 75 }), "ratchet-floor.json"),
    ).toThrow(FloorError);
  });

  it("names the error FloorError", () => {
    expect(new FloorError("x").name).toBe("FloorError");
  });
});

describe("readCurrentState", () => {
  it("throws FloorError when the stryker break is null", () => {
    const dir = fixtureWith({
      "mutation-gate.json": JSON.stringify({ critical: [], allowed: [] }),
      "stryker.config.json": JSON.stringify({ thresholds: { break: null } }),
    });
    expect(() => readCurrentState(dir)).toThrow(FloorError);
    expect(() => readCurrentState(dir)).toThrow(
      "stryker break must be a number",
    );
  });

  it("throws FloorError when the thresholds are missing", () => {
    const dir = fixtureWith({
      "mutation-gate.json": JSON.stringify({ critical: [], allowed: [] }),
      "stryker.config.json": JSON.stringify({}),
    });
    expect(() => readCurrentState(dir)).toThrow(FloorError);
  });

  it("reads the real stryker break and counts allowed entries per file", () => {
    const state = readCurrentState(".");
    expect(state.strykerBreak).toBe(75);
    expect(
      Object.values(state.allowedPerFile).reduce((sum, n) => sum + n, 0),
    ).toBe(57);
    expect(Object.keys(state.allowedPerFile)).toHaveLength(27);
  });

  it("reads the critical prefixes including the ratchet directory", () => {
    const state = readCurrentState(".");
    expect(state.critical).toHaveLength(60);
    expect(state.critical).toContain("src/shared/lib/archive/");
    expect(state.critical).toContain("src/features/share-links/");
    expect(state.critical).toContain(
      "src/features/contacts/services/references.ts",
    );
    expect(state.critical).toContain("src/features/numbering/");
    expect(state.critical).toContain("src/features/feature-flags/");
    expect(state.critical).toContain("src/features/list-export/");
    expect(state.critical).toContain("src/features/workflows/");
    expect(state.critical).toContain("src/shared/lib/call-log/");
    expect(state.critical).toContain("src/shared/lib/rate-limit/");
    expect(state.critical).toContain("src/shared/lib/delete-in-batches.ts");
    expect(state.critical).toContain("src/shared/lib/outbound/");
    expect(state.critical).toContain(
      "src/shared/lib/numbers/decimal-arithmetic.ts",
    );
    expect(state.critical).toContain("src/shared/lib/external-services/");
    expect(state.critical).toContain("src/features/storage/services/");
    expect(state.critical).toContain("src/features/uploads/services/");
    expect(state.critical).toContain("src/shared/lib/auth/");
    expect(state.critical).toContain("scripts/gato/ratchet/");
    expect(state.critical).toContain("src/features/devtools/services/");
    expect(state.critical).toContain("src/shared/lib/redaction/");
    expect(state.critical).toContain("src/shared/lib/mail/attachments.ts");
    expect(state.critical).toContain("src/shared/lib/mail/override.ts");
    expect(state.critical).toContain("src/shared/lib/mail/queue.ts");
    expect(state.critical).toContain("src/shared/lib/logger.ts");
    expect(state.critical).toContain("src/shared/lib/ids/");
    expect(state.critical).toContain("src/shared/lib/signing/");
    expect(state.critical).toContain("src/features/webhooks/services/");
    expect(state.critical).toContain(
      "src/features/webhooks/contracts/webhook.schemas.ts",
    );
    expect(state.critical).toContain(
      "src/features/webhooks/contracts/same-events.ts",
    );
  });

  it("reads the legacy allowlist paths", () => {
    const state = readCurrentState(".");
    expect(state.legacyAllowlist).toHaveLength(48);
    expect(state.legacyAllowlist).toContain("docs/plans");
  });
});

describe("ratchet floor of the repository", () => {
  const floorText = readFileSync("ratchet-floor.json", "utf8");

  it("is not looser than the current state", () => {
    expect(
      compareToFloor(
        readCurrentState("."),
        parseFloor(floorText, "ratchet-floor.json"),
      ),
    ).toEqual([]);
  });

  it("records the state generated from main", () => {
    const parsed = parseFloor(floorText, "ratchet-floor.json");
    expect(parsed.strykerBreak).toBe(75);
    expect(parsed.critical).toHaveLength(21);
    expect(parsed.critical).toContain("src/features/storage/services/");
    expect(parsed.critical).toContain("src/features/uploads/services/");
    expect(parsed.critical).toContain("scripts/gato/ratchet/");
    expect(
      Object.values(parsed.allowedPerFile).reduce((sum, n) => sum + n, 0),
    ).toBe(60);
    expect(Object.keys(parsed.allowedPerFile)).toHaveLength(29);
    expect(parsed.legacyAllowlist).toHaveLength(48);
  });

  it("is listed as gatoOnly", () => {
    const gato = JSON.parse(readFileSync("gato/gato.json", "utf8")) as {
      gatoOnly: string[];
    };
    expect(gato.gatoOnly).toContain("ratchet-floor.json");
  });

  it("has the ratchet directory on the critical list of the gate", () => {
    const gate = JSON.parse(readFileSync("mutation-gate.json", "utf8")) as {
      critical: string[];
    };
    expect(gate.critical).toContain("scripts/gato/ratchet/");
  });
});
