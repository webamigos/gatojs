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
  const feature = path.join(root, "src", FEATURES, "links-probe");
  fs.mkdirSync(feature);
  fs.writeFileSync(
    path.join(feature, "jobs.ts"),
    `import * as imported from "${specifier}";\nexport const jobs = { imported };\n`,
  );
  return findWorkerGraphViolations(root).filter((line) =>
    line.startsWith("src/features/links-probe/"),
  );
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "share-links-api-"));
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

describe("a job that makes or closes a link", () => {
  it("reaches nothing from Next or React", () => {
    expect(
      fs.existsSync(path.join(source, "features/share-links/api.ts")),
    ).toBe(true);

    expect(jobImporting("@/features/share-links/api")).toEqual([]);
  });

  it("would be reported if it reached next-intl", () => {
    expect(jobImporting("@/shared/lib/commands/command-errors")).toContain(
      "src/features/links-probe/jobs.ts reaches next-intl/server via src/features/links-probe/jobs.ts → src/shared/lib/commands/command-errors.ts",
    );
  });
});
