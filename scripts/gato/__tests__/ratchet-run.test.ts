import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runRatchet } from "../ratchet/run";

const directories: string[] = [];

afterEach(() => {
  for (const dir of directories.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const itemId = "allowed:src/a/x.ts:StringLiteral";

function fixture(skip?: unknown): string {
  const dir = mkdtempSync(path.join(tmpdir(), "ratchet-run-"));
  directories.push(dir);
  const files: Record<string, string> = {
    "mutation-gate.json": JSON.stringify(
      {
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
      },
      null,
      2,
    ),
    "ratchet-floor.json": JSON.stringify(
      {
        strykerBreak: 75,
        critical: ["src/a/"],
        allowedPerFile: { "src/a/x.ts": 1 },
        legacyAllowlist: [],
      },
      null,
      2,
    ),
    "stryker.config.json": JSON.stringify({
      mutate: ["src/**/*.ts"],
      thresholds: { break: 75 },
    }),
  };
  if (skip !== undefined) {
    files[".gato/ratchet-skip.json"] = JSON.stringify(skip);
  }
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

function snapshot(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  const visit = (relative: string) => {
    for (const item of readdirSync(path.join(root, relative), {
      withFileTypes: true,
    })) {
      const next = path.join(relative, item.name);
      if (item.isDirectory()) {
        visit(next);
      } else {
        result[next] = readFileSync(path.join(root, next)).toString();
      }
    }
  };
  visit("");
  return result;
}

function run(
  root: string,
  argv: string[],
  overrides: {
    openRatchetPrs?: number;
    lastPrDate?: string;
  } = {},
) {
  const lines: string[] = [];
  const code = runRatchet(argv, {
    root,
    today: "2026-12-07",
    openRatchetPrs: () => overrides.openRatchetPrs ?? 0,
    lastPrDate: () => overrides.lastPrDate,
    sourcesChangedAt: () => undefined,
    write: (line: string) => lines.push(line),
  });
  return { code, output: lines.join("\n") };
}

describe("runRatchet --item brakes", () => {
  it("applies the item and exits 0 when no brake holds", () => {
    const root = fixture();
    const result = run(root, ["--item", itemId], {
      lastPrDate: "2026-12-06",
    });
    expect(result.code).toBe(0);
    expect(result.output).toContain(`applied ${itemId}`);
    expect(JSON.parse(snapshot(root)["mutation-gate.json"]).allowed).toEqual(
      [],
    );
  });

  it("refuses while a ratchet pull request is open and changes nothing", () => {
    const root = fixture();
    const before = snapshot(root);
    const result = run(root, ["--item", itemId], { openRatchetPrs: 1 });
    expect(result.code).toBe(1);
    expect(result.output).toContain("a ratchet pull request is already open");
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses when a ratchet pull request was opened today and changes nothing", () => {
    const root = fixture();
    const before = snapshot(root);
    const result = run(root, ["--item", itemId], {
      lastPrDate: "2026-12-07",
    });
    expect(result.code).toBe(1);
    expect(result.output).toContain("a ratchet pull request was opened today");
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses an item that reached the retry limit and changes nothing", () => {
    const root = fixture({ failures: { [itemId]: 2 }, skipped: [itemId] });
    const before = snapshot(root);
    const result = run(root, ["--item", itemId]);
    expect(result.code).toBe(1);
    expect(result.output).toContain(itemId);
    expect(result.output).not.toContain(`applied ${itemId}`);
    expect(snapshot(root)).toEqual(before);
  });

  it("does not apply on --dry-print even when no brake holds", () => {
    const root = fixture();
    const before = snapshot(root);
    const result = run(root, ["--item", itemId, "--dry-print"]);
    expect(result.code).toBe(0);
    expect(result.output).toContain(`would apply ${itemId}`);
    expect(snapshot(root)).toEqual(before);
  });
});
