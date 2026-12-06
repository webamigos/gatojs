// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const agentsMd = fs.readFileSync(path.join(repoRoot, "AGENTS.md"), "utf8");

const taskRouterRows = (text: string): string[] => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line === "## Task Router");
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  const section = end === -1 ? rest : rest.slice(0, end);
  return section.filter((line) => line.startsWith("|"));
};

const firstCell = (row: string): string => row.split("|")[1]?.trim() ?? "";

const securityRows = taskRouterRows(agentsMd).filter((row) =>
  firstCell(row).includes("Security review"),
);

describe("the Task Router row for the security review", () => {
  it("has exactly one row whose first cell contains Security review", () => {
    expect(securityRows).toHaveLength(1);
  });

  it("names the gato-security-review skill in the row", () => {
    expect(securityRows[0] ?? "").toContain("gato-security-review");
  });

  it("cites the exact skill path in the row", () => {
    expect(securityRows[0] ?? "").toContain(
      ".agents/skills/gato-security-review/SKILL.md",
    );
  });

  it("states that the skill is read-only", () => {
    expect(securityRows[0] ?? "").toContain("read-only");
  });

  it("says gato-ship runs it when the diff touches a sensitive area", () => {
    expect(securityRows[0] ?? "").toContain(
      "run by gato-ship when the diff touches a sensitive area",
    );
  });

  it("keeps the row inside the table with two cells like its neighbours", () => {
    expect(securityRows[0] ?? "").toMatch(/^\|[^|]+\|[^|]+\|$/);
  });
});
