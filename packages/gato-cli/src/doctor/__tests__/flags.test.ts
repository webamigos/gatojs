import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { flagsDoctorLines } from "../flags.js";

const PROJECTS = "src/features/projects/flags.ts";
const AI_SUMMARY_IS_LATE =
  "flags: projects.ai-summary in src/features/projects/flags.ts was due for removal on 2026-12-30. Remove the flag and its old code, or give it a later removeBy.";
const PROJECTS_NOT_CHECKED =
  "flags: src/features/projects/flags.ts has a removeBy that is not written as a day, so it was not checked.";

const LATE_FLAG = `defineFlag({
  key: "projects.ai-summary",
  label: { en: "AI summary" },
  default: false,
  removeBy: "2026-12-30",
})`;

function linesOf(source: string): string[] {
  return flagsDoctorLines({
    today: "2026-12-31",
    files: [{ path: PROJECTS, source }],
  });
}

describe("the day of removal of a flag", () => {
  it("is reported the day after it", () => {
    expect(linesOf(`export const flags = [${LATE_FLAG}];`)).toEqual([
      AI_SUMMARY_IS_LATE,
    ]);
  });

  it("is not reported on that day", () => {
    expect(
      linesOf(`export const flags = [defineFlag({
        key: "projects.ai-summary",
        label: { en: "AI summary" },
        default: false,
        removeBy: "2026-12-31",
      })];`),
    ).toEqual([]);
  });

  it("does not depend on the order of the properties or on the quotes", () => {
    expect(
      linesOf(
        "const a = defineFlag({ removeBy: '2026-12-30', default: false, label: { en: 'AI' }, key: 'projects.ai-summary' });",
      ),
    ).toEqual([AI_SUMMARY_IS_LATE]);
  });

  it("is not asked from a permanent flag", () => {
    expect(
      linesOf(`export const flags = [defineFlag({
        key: "projects.pdf-export",
        label: { en: "PDF export" },
        default: true,
        permanent: "Emergency stop since 2026-01-01",
      })];`),
    ).toEqual([]);
  });

  it("is reported with the key of the late flag only", () => {
    expect(
      linesOf(`
        const newList = defineFlag({
          key: "projects.new-list",
          label: { en: "New list" },
          default: false,
          removeBy: "2027-06-30",
        });
        const aiSummary = ${LATE_FLAG};
        const pdfExport = defineFlag({
          key: "projects.pdf-export",
          label: { en: "PDF export" },
          default: true,
          permanent: "Emergency stop",
        });
        export const flags = [newList, aiSummary, pdfExport];
      `),
    ).toEqual([AI_SUMMARY_IS_LATE]);
  });

  it.each([
    ["a block comment", `/* ${LATE_FLAG} */\nexport const flags = [];`],
    [
      "line comments",
      '// defineFlag({ key: "projects.ai-summary", removeBy: "2026-12-30" })\nexport const flags = [];',
    ],
  ])("does not count in %s", (_name, source) => {
    expect(linesOf(source)).toEqual([]);
  });
});

describe("a removeBy that is not written as a day", () => {
  it("is reported once per file, also with two such flags", () => {
    expect(
      linesOf(`
        const END = "2026-12-30";
        export const flags = [
          defineFlag({ key: "projects.a", label: {}, default: false, removeBy: END }),
          defineFlag({ key: "projects.b", label: {}, default: false, removeBy: END }),
        ];
      `),
    ).toEqual([PROJECTS_NOT_CHECKED]);
  });

  it("does not hide a late flag of the same file", () => {
    const lines = linesOf(`export const flags = [
      defineFlag({ key: "projects.a", label: {}, default: false, removeBy: END }),
      ${LATE_FLAG},
    ];`);

    expect(lines).toHaveLength(2);
    expect(lines).toContain(PROJECTS_NOT_CHECKED);
    expect(lines).toContain(AI_SUMMARY_IS_LATE);
  });
});

const labels = fc
  .array(
    fc.constantFrom("//", "/*", "*/", "{", "}", "(", ")", "'", '"', "`", "\\"),
    { maxLength: 8 },
  )
  .map((parts) => parts.join(" "));

test.prop([labels])(
  "a late flag is reported whatever characters its label has",
  (label) => {
    expect(
      linesOf(
        `export const flags = [defineFlag({ key: "projects.ai-summary", label: { en: ${JSON.stringify(label)} }, default: false, removeBy: "2026-12-30" })];`,
      ),
    ).toEqual([AI_SUMMARY_IS_LATE]);
  },
);
