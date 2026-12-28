import { describe, expect, it } from "vitest";
import { planReport } from "../report.js";
import type { PlanAction, PlannedFile } from "../plan.js";

function warningFor(count: number): string | undefined {
  const lines = planReport({
    plan: {
      files: [],
      mismatchedBase: Array.from({ length: count }, (_, index) => `f${index}`),
    },
    from: "0.1.0",
    to: "0.2.0",
    dryRun: false,
  });
  return lines.find((line) => line.startsWith("Warning:"));
}

describe("planReport: linia Uwaga", () => {
  it("bez plików różnych od tagu nie ma linii Uwaga", () => {
    expect(warningFor(0)).toBeUndefined();
  });

  it("1 plik dostaje liczbę pojedynczą i zaimek it", () => {
    expect(warningFor(1)).toBe(
      "Warning: 1 file differs from the v0.1.0 tag; treated it as changed in the project",
    );
  });

  it.each([2, 4, 5, 11, 22, 112])(
    "%i plików dostaje liczbę mnogą i zaimek them",
    (count) => {
      expect(warningFor(count)).toBe(
        `Warning: ${count} files differ from the v0.1.0 tag; treated them as changed in the project`,
      );
    },
  );

  it("cały raport dla 2 plików: nagłówek, brak zmian i Uwaga", () => {
    expect(
      planReport({
        plan: { files: [], mismatchedBase: ["a", "b"] },
        from: "0.1.0",
        to: "0.2.0",
        dryRun: true,
      }),
    ).toEqual([
      "Update plan for GatoJS 0.1.0 → 0.2.0 (project not changed)",
      "  no file changes",
      "Warning: 2 files differ from the v0.1.0 tag; treated them as changed in the project",
    ]);
  });
});

function planned(path: string, action: PlanAction): PlannedFile {
  return { path, action, reason: null, content: null, mode: null };
}

describe("planReport: kolejność linii", () => {
  it("pliki jednej akcji podane nie po kolei trafiają do raportu posortowane po ścieżce w porządku punktów kodowych", () => {
    expect(
      planReport({
        plan: {
          files: [
            planned("src/z.ts", "added"),
            planned("src/y.ts", "updated"),
            planned("src/a.ts", "added"),
            planned("src/c.ts", "updated"),
            planned("src/B.ts", "added"),
          ],
          mismatchedBase: [],
        },
        from: "0.1.0",
        to: "0.2.0",
        dryRun: true,
      }),
    ).toEqual([
      "Update plan for GatoJS 0.1.0 → 0.2.0 (project not changed)",
      "  updated        src/c.ts",
      "  updated        src/y.ts",
      "  added          src/B.ts",
      "  added          src/a.ts",
      "  added          src/z.ts",
    ]);
  });
});

const ELEVEN = [
  "src/a.ts",
  "src/b.ts",
  "src/c.ts",
  "src/d.ts",
  "src/e.ts",
  "src/f.ts",
  "src/g.ts",
  "src/h.ts",
  "src/i.ts",
  "src/j.ts",
  "src/k.ts",
];
const TEN = ELEVEN.slice(0, 10);

function linesFor(files: PlannedFile[], dryRun: boolean): string[] {
  return planReport({
    plan: { files, mismatchedBase: [] },
    from: "0.1.0",
    to: "0.2.0",
    dryRun,
  });
}

const all = (paths: string[], action: PlanAction) =>
  paths.map((path) => planned(path, action));

describe("planReport: long groups", () => {
  it("lists ten updated files one by one", () => {
    expect(linesFor(all(TEN, "updated"), false)).toEqual([
      "Updating GatoJS 0.1.0 → 0.2.0",
      "  updated        src/a.ts",
      "  updated        src/b.ts",
      "  updated        src/c.ts",
      "  updated        src/d.ts",
      "  updated        src/e.ts",
      "  updated        src/f.ts",
      "  updated        src/g.ts",
      "  updated        src/h.ts",
      "  updated        src/i.ts",
      "  updated        src/j.ts",
    ]);
  });

  it.each([
    [
      "updated",
      "  updated        11 files (git status --short -uall lists them)",
    ],
    [
      "added",
      "  added          11 files (git status --short -uall lists them)",
    ],
    [
      "removed",
      "  removed        11 files (git status --short -uall lists them)",
    ],
  ] as const)("counts eleven %s files in one line", (action, line) => {
    expect(linesFor(all(ELEVEN, action), false)).toEqual([
      "Updating GatoJS 0.1.0 → 0.2.0",
      line,
    ]);
  });

  it.each(["added", "removed"] as const)(
    "lists ten %s files one by one",
    (action) => {
      const lines = linesFor(all(TEN, action), false);

      expect(lines).toHaveLength(11);
      expect(lines.join("\n")).not.toContain("10 files");
    },
  );

  it("counts each action on its own and keeps the order of the actions", () => {
    expect(
      linesFor(
        [
          ...all(ELEVEN, "removed"),
          planned("src/z.ts", "added"),
          planned("src/y.ts", "merged"),
          ...all(ELEVEN, "updated"),
        ],
        false,
      ),
    ).toEqual([
      "Updating GatoJS 0.1.0 → 0.2.0",
      "  updated        11 files (git status --short -uall lists them)",
      "  merged         src/y.ts",
      "  added          src/z.ts",
      "  removed        11 files (git status --short -uall lists them)",
    ]);
  });

  it("does not add up files of different actions", () => {
    const lines = linesFor(
      [
        ...all(["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"], "updated"),
        ...all(["src/e.ts", "src/f.ts", "src/g.ts", "src/h.ts"], "added"),
        ...all(["src/i.ts", "src/j.ts", "src/k.ts", "src/l.ts"], "removed"),
      ],
      false,
    );

    expect(lines).toHaveLength(13);
    expect(lines).toContain("  added          src/e.ts");
  });

  it("always lists every file that a person must look at", () => {
    const lines = linesFor(
      [
        ...all(ELEVEN, "merged"),
        ...all(ELEVEN, "conflict"),
        ...all(ELEVEN, "needs decision"),
      ],
      false,
    );

    expect(lines).toHaveLength(34);
    expect(lines).toContain("  merged         src/k.ts");
    expect(lines).toContain("  conflict       src/k.ts");
    expect(lines).toContain("  needs decision src/k.ts");
    expect(lines.join("\n")).not.toContain("files (");
  });

  it.each([
    ["updated", "  updated        src/k.ts"],
    ["added", "  added          src/k.ts"],
    ["removed", "  removed        src/k.ts"],
  ] as const)("lists eleven %s files in a dry run", (action, last) => {
    const lines = linesFor(all(ELEVEN, action), true);

    expect(lines).toHaveLength(12);
    expect(lines.at(-1)).toBe(last);
  });
});
