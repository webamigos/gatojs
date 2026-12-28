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

function workerFileImporting(specifier: string): void {
  const feature = path.join(root, "src", FEATURES, "workflows-probe");
  fs.mkdirSync(feature);
  fs.writeFileSync(
    path.join(feature, "jobs.ts"),
    `import * as imported from "${specifier}";\nexport const jobs = { imported };\n`,
  );
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "workflows-api-"));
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

describe("a worker file that imports the workflows API", () => {
  it("reaches nothing from Next or React", () => {
    expect(fs.existsSync(path.join(source, "features/workflows/api.ts"))).toBe(
      true,
    );
    workerFileImporting("@/features/workflows/api");

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows-probe/"),
      ),
    ).toEqual([]);
  });

  it("reaches nothing from Next or React through the waiting records", () => {
    expect(
      fs.existsSync(
        path.join(source, "features/workflows/services/waiting-records.ts"),
      ),
    ).toBe(true);
    workerFileImporting("@/features/workflows/services/waiting-records");

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows-probe/"),
      ),
    ).toEqual([]);
  });

  it("reaches nothing from Next or React through the import of a history", () => {
    expect(
      fs.existsSync(path.join(source, "features/workflows/import.ts")),
    ).toBe(true);
    workerFileImporting("@/features/workflows/import");

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows-probe/"),
      ),
    ).toEqual([]);
  });

  it("would be reported if it reached next-intl", () => {
    workerFileImporting("@/shared/lib/commands/command-errors");

    expect(findWorkerGraphViolations(root)).toContain(
      "src/features/workflows-probe/jobs.ts reaches next-intl/server via src/features/workflows-probe/jobs.ts → src/shared/lib/commands/command-errors.ts",
    );
  });
});
