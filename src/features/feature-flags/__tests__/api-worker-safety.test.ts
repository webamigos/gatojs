// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findWorkerGraphViolations } from "../../../../scripts/lib/architecture/worker-graph";

const source = path.resolve(import.meta.dirname, "../../..");
const FEATURES = "features";

let root: string;

function link(entry: string): void {
  fs.symlinkSync(path.join(source, entry), path.join(root, "src", entry));
}

function jobImporting(specifier: string): string[] {
  const feature = path.join(root, "src", FEATURES, "flags-probe");
  fs.mkdirSync(feature);
  fs.writeFileSync(
    path.join(feature, "jobs.ts"),
    `import * as imported from "${specifier}";\nexport const jobs = { imported };\n`,
  );
  return findWorkerGraphViolations(root).filter((line) =>
    line.startsWith("src/features/flags-probe/"),
  );
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "feature-flags-api-"));
  fs.mkdirSync(path.join(root, "src", FEATURES), { recursive: true });
  fs.readdirSync(source)
    .filter((entry) => entry !== FEATURES)
    .forEach(link);
  fs.readdirSync(path.join(source, FEATURES)).forEach((feature) =>
    link(path.join(FEATURES, feature)),
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("a job that asks about a flag", () => {
  it("reaches nothing from Next or React", () => {
    expect(
      fs.existsSync(path.join(source, "features/feature-flags/api.ts")),
    ).toBe(true);

    expect(jobImporting("@/features/feature-flags/api")).toEqual([]);
  });

  it("would be reported if it reached next-intl", () => {
    expect(jobImporting("@/shared/lib/commands/command-errors")).toContain(
      "src/features/flags-probe/jobs.ts reaches next-intl/server via src/features/flags-probe/jobs.ts → src/shared/lib/commands/command-errors.ts",
    );
  });
});
