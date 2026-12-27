// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const fixture = path.join(
  repoRoot,
  "packages/gato-cli/src/__tests__/fixtures/customized-project",
);

let directory: string;
let project: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "customized-integration-"));
  project = path.join(directory, "project");
  mkdirSync(project);
  mkdirSync(path.join(directory, "bin"));
  writeFileSync(
    path.join(directory, "bin/npm"),
    '#!/usr/bin/env bash\nprintf "%s\\n" "$@" > "$CALLS_FILE"\nexit "$NPM_EXITS"\n',
    { mode: 0o755 },
  );
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

function runScript(npmExits = "0") {
  const callsFile = path.join(directory, "calls");
  writeFileSync(callsFile, "");
  const { status, stderr } = spawnSync(
    "bash",
    [path.join(repoRoot, "scripts/gato/ci/customized-integration-tests.sh")],
    {
      cwd: project,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${path.join(directory, "bin")}${path.delimiter}${process.env.PATH}`,
        CALLS_FILE: callsFile,
        NPM_EXITS: npmExits,
      },
    },
  );
  return {
    status,
    stderr,
    npm: readFileSync(callsFile, "utf8").split("\n").filter(Boolean),
  };
}

function missingFiles(): string[] {
  return [...runScript().stderr.matchAll(/^MISSING: (.+)$/gm)].map(
    ([, file]) => file ?? "",
  );
}

function addToProject(files: readonly string[]): void {
  for (const file of files) {
    const target = path.join(project, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "");
  }
}

describe("customized-integration-tests.sh", () => {
  it("selects 8 integration tests that GatoJS or the fixture has", () => {
    const selected = missingFiles();

    expect(selected).toHaveLength(8);
    expect(
      selected.filter(
        (file) =>
          !file.endsWith(".integration.test.ts") ||
          ![repoRoot, fixture].some((root) =>
            existsSync(path.join(root, file)),
          ),
      ),
    ).toEqual([]);
  });

  it("runs every selected test", () => {
    const selected = missingFiles();
    addToProject(selected);

    expect(runScript()).toEqual({
      status: 0,
      stderr: "",
      npm: ["run", "test:integration:all", "--", ...selected],
    });
  });

  it("fails and runs nothing when one selected test is missing", () => {
    const [absent = "", ...present] = missingFiles();
    addToProject(present);

    const { status, stderr, npm } = runScript();

    expect(status).toBe(1);
    expect(stderr).toContain(`MISSING: ${absent}`);
    expect(npm).toEqual([]);
  });

  it("fails when a test fails", () => {
    addToProject(missingFiles());

    expect(runScript("1").status).toBe(1);
  });
});
