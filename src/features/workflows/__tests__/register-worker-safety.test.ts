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

function registrationImporting(specifier: string): string[] {
  const feature = path.join(root, "src", FEATURES, "register-probe");
  fs.mkdirSync(feature);
  fs.writeFileSync(
    path.join(feature, "workflows.ts"),
    `import * as imported from "${specifier}";\nexport const workflows = [imported];\n`,
  );
  return findWorkerGraphViolations(root).filter((line) =>
    line.startsWith("src/features/register-probe/"),
  );
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "workflows-register-"));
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

describe("the workflows.ts of a feature", () => {
  it("reaches nothing from Next or React through the registration", () => {
    expect(
      fs.existsSync(path.join(source, "features/workflows/register.ts")),
    ).toBe(true);

    expect(registrationImporting("@/features/workflows/register")).toEqual([]);
  });

  it("is reported when it reaches next-intl", () => {
    expect(
      registrationImporting("@/shared/lib/commands/command-errors"),
    ).toContain(
      "src/features/register-probe/workflows.ts reaches next-intl/server via src/features/register-probe/workflows.ts → src/shared/lib/commands/command-errors.ts",
    );
  });
});

describe("the list of registered workflows", () => {
  it("can be read in the worker", () => {
    expect(
      fs.existsSync(
        path.join(source, "features/workflows/services/registry.ts"),
      ),
    ).toBe(true);

    expect(
      registrationImporting("@/features/workflows/services/registry"),
    ).toEqual([]);
  });
});
