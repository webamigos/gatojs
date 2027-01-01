// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("jobs devtools tab files", () => {
  it("keeps the tab component a client component", () => {
    expect(readRepoFile("src/features/jobs/devtools-tab.tsx")).toMatch(
      /^\s*["']use client["']/,
    );
  });

  it("keeps the overview action a server action", () => {
    expect(
      readRepoFile("src/features/jobs/services/commands/devtools-overview.ts"),
    ).toMatch(/^\s*["']use server["']/);
  });
});

describe("jobs extension points", () => {
  it("lists the jobs.queues devtools tab as experimental", () => {
    const points = JSON.parse(
      readRepoFile("src/features/jobs/extension-points.json"),
    );

    expect(points.devtoolsTabs).toStrictEqual({
      "jobs.queues": {
        stability: "experimental",
        description:
          "Enqueues of the request and queue counts in the dev console",
      },
    });
  });
});

describe("src/devtools.generated.ts", () => {
  const lines = () => readRepoFile("src/devtools.generated.ts").split("\n");

  it("imports the jobs devtools tabs", () => {
    expect(lines()).toContain(
      'import { devtoolsTabs as jobsDevtoolsTabs } from "@/features/jobs/devtools";',
    );
  });

  it("lists the devtools mail tab and the jobs tabs, behind the enabled-module filter", () => {
    const list = lines().find((line) =>
      line.startsWith("export const moduleDevtoolsTabs = "),
    );

    expect(list).toMatch(
      /^export const moduleDevtoolsTabs = enabledModuleEntries\(\[\{ module: "devtools", value: devtoolsDevtoolsTabs \}(, \{ module: "[a-z-]+", value: \w+DevtoolsTabs \})*, \{ module: "jobs", value: jobsDevtoolsTabs \}(, \{ module: "[a-z-]+", value: \w+DevtoolsTabs \})*\], gatoConfig\);$/,
    );
  });

  it("no longer exports the empty tab list", () => {
    expect(lines()).not.toContain(
      "export const moduleDevtoolsTabs: never[] = [];",
    );
  });
});
