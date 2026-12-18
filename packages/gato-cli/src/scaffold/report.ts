import type { ScaffoldReport } from "./types.js";

function lines(items: readonly string[]): string {
  return items.map((item) => `${item}\n`).join("");
}

function section(title: string, items: readonly string[]): string {
  return items.length === 0
    ? ""
    : `\n${title}\n${lines(items.map((item) => `  ${item}`))}`;
}

export function refusalText(problems: readonly string[]): string {
  return `Nothing was written:\n${lines(problems.map((problem) => `- ${problem}`))}`;
}

export function humanReport(report: ScaffoldReport): {
  stdout: string;
  stderr: string;
} {
  if (!report.ok) {
    return { stdout: "", stderr: refusalText(report.problems) };
  }
  const [create, update] = report.dryRun
    ? ["would create", "would update"]
    : ["created", "updated"];
  const stdout = [
    lines(report.created.map((path) => `${create} ${path}`)),
    lines(report.updated.map((path) => `${update} ${path}`)),
    section(
      "Skipped:",
      report.skipped.map(({ path, reason }) => `${path}: ${reason}`),
    ),
    section(
      "Translate these keys:",
      report.toTranslate.map(({ path, keys }) => `${path}: ${keys.join(", ")}`),
    ),
    section("Next steps:", report.nextSteps),
    section(
      "Tests for the test-writer:",
      report.tests.map(
        ({ kind, path, subjects }) => `${kind} ${path}: ${subjects.join(", ")}`,
      ),
    ),
  ].join("");
  return { stdout, stderr: "" };
}

export function jsonReport(report: ScaffoldReport): string {
  return `${JSON.stringify(report)}\n`;
}
