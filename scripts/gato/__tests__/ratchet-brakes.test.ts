import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  canStart,
  parseSkipFile,
  registerFailure,
  SkipFileError,
  type SkipFile,
} from "../ratchet/brakes";
import { excludeSkipped } from "../ratchet/pick";

const empty: SkipFile = { failures: {}, skipped: [] };
const item = "allowed:src/a.ts:StringLiteral";

describe("canStart", () => {
  it("refuses while a ratchet pull request is open", () => {
    expect(
      canStart({
        openRatchetPrs: 1,
        lastPrDate: undefined,
        today: "2026-12-07",
      }),
    ).toEqual({ ok: false, reason: "a ratchet pull request is already open" });
  });

  it("refuses with several open ratchet pull requests", () => {
    expect(
      canStart({
        openRatchetPrs: 3,
        lastPrDate: "2026-01-01",
        today: "2026-12-07",
      }),
    ).toEqual({ ok: false, reason: "a ratchet pull request is already open" });
  });

  it("refuses when a pull request was opened today", () => {
    expect(
      canStart({
        openRatchetPrs: 0,
        lastPrDate: "2026-12-07",
        today: "2026-12-07",
      }),
    ).toEqual({ ok: false, reason: "a ratchet pull request was opened today" });
  });

  it("allows a start when the last pull request was yesterday", () => {
    expect(
      canStart({
        openRatchetPrs: 0,
        lastPrDate: "2026-12-06",
        today: "2026-12-07",
      }),
    ).toEqual({ ok: true });
  });

  it("allows a start when there was never a pull request", () => {
    expect(
      canStart({
        openRatchetPrs: 0,
        lastPrDate: undefined,
        today: "2026-12-07",
      }),
    ).toEqual({ ok: true });
  });

  it("reports the open pull request before the daily ceiling", () => {
    expect(
      canStart({
        openRatchetPrs: 1,
        lastPrDate: "2026-12-07",
        today: "2026-12-07",
      }),
    ).toEqual({ ok: false, reason: "a ratchet pull request is already open" });
  });

  test.prop([fc.integer({ min: 1, max: 20 })])(
    "never allows a start while any ratchet pull request is open",
    (open) => {
      expect(
        canStart({
          openRatchetPrs: open,
          lastPrDate: undefined,
          today: "2026-12-07",
        }).ok,
      ).toBe(false);
    },
  );
});

describe("registerFailure", () => {
  it("does not skip an item after the first failure", () => {
    const skip = registerFailure(empty, item);
    expect(skip.skipped).not.toContain(item);
    expect(skip.failures[item]).toBe(1);
  });

  it("skips an item after the second failure", () => {
    const skip = registerFailure(registerFailure(empty, item), item);
    expect(skip.skipped).toEqual([item]);
    expect(skip.failures[item]).toBe(2);
  });

  it("counts failures per item", () => {
    const skip = registerFailure(registerFailure(empty, item), "other");
    expect(skip.skipped).toEqual([]);
    expect(skip.failures).toEqual({ [item]: 1, other: 1 });
  });

  it("does not list an item twice after more failures", () => {
    let skip = empty;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      skip = registerFailure(skip, item);
    }
    expect(skip.skipped).toEqual([item]);
  });

  it("does not mutate the skip file it is given", () => {
    registerFailure(empty, item);
    expect(empty).toEqual({ failures: {}, skipped: [] });
  });

  it("removes the item from the ranking once it is skipped", () => {
    const skip = registerFailure(registerFailure(empty, item), item);
    const candidates = [
      {
        source: "allowed",
        id: item,
        label: item,
        cost: 1,
        ageDays: 1,
        killable: true,
        securitySensitive: false,
      },
    ];
    expect(excludeSkipped(candidates, skip)).toEqual([]);
  });
});

describe("parseSkipFile", () => {
  it("parses a valid skip file", () => {
    expect(
      parseSkipFile(
        '{"failures":{"x":1},"skipped":["y"]}',
        ".gato/ratchet-skip.json",
      ),
    ).toEqual({ failures: { x: 1 }, skipped: ["y"] });
  });

  it("throws SkipFileError naming the path for invalid JSON", () => {
    expect(() => parseSkipFile("{", ".gato/ratchet-skip.json")).toThrow(
      SkipFileError,
    );
    expect(() => parseSkipFile("{", ".gato/ratchet-skip.json")).toThrow(
      /^Invalid \.gato\/ratchet-skip\.json/,
    );
  });

  it("throws SkipFileError for a wrong shape", () => {
    expect(() =>
      parseSkipFile('{"failures":[],"skipped":"x"}', ".gato/ratchet-skip.json"),
    ).toThrow(SkipFileError);
  });
});

describe("SkipFileError", () => {
  function thrown(text: string): Error {
    try {
      parseSkipFile(text, "x.json");
    } catch (error) {
      return error as Error;
    }
    throw new Error("did not throw");
  }

  it("is named SkipFileError", () => {
    expect(thrown("{").name).toBe("SkipFileError");
    expect(new SkipFileError("m").name).toBe("SkipFileError");
  });

  it("keeps the parser reason after the path for invalid JSON", () => {
    expect(thrown("{").message).toMatch(/^Invalid x\.json: .*JSON/);
  });

  it("keeps the schema reason after the path for a wrong shape", () => {
    expect(thrown('{"failures":{},"skipped":"x"}').message).toMatch(
      /^Invalid x\.json: [\s\S]*skipped/,
    );
  });
});
