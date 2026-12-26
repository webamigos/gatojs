// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSourceModules } from "../../../packages/create-gato-app/src/source-modules";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const DESCRIPTION =
  "Files for your features: an upload component and API, on disk or in S3 (no page of its own)";

type State = { modules: Record<string, { manifest: { description: string } }> };

const state = JSON.parse(
  fs.readFileSync(path.join(repoRoot, ".gato/state.json"), "utf8"),
) as State;

let project: string;

beforeEach(() => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), "uploads-description-"));
  fs.mkdirSync(path.join(project, ".gato"));
  fs.writeFileSync(
    path.join(project, ".gato/state.json"),
    JSON.stringify({
      ...state,
      modules: { core: state.modules.core },
      projectModules: {},
    }),
  );
});

afterEach(() => {
  fs.rmSync(project, { recursive: true, force: true });
});

describe("the description of uploads says that it has no page", () => {
  it("in the module question of the wizard", async () => {
    const modules = await readSourceModules(repoRoot);

    expect(
      modules.find((module) => module.name === "uploads")?.description,
    ).toBe(DESCRIPTION);
  });

  it("in gato list of a project without uploads", () => {
    const { stdout, status } = spawnSync(
      process.execPath,
      [path.join(repoRoot, ".gato/bin/gato.mjs"), "list", "--source", repoRoot],
      { cwd: project, encoding: "utf8" },
    );

    expect(status).toBe(0);
    expect(
      stdout
        .split("\n")
        .find((line) => line.startsWith("  uploads "))
        ?.split(" — ")[1],
    ).toBe(`${DESCRIPTION} (requires: storage)`);
  });

  it.each([
    [
      "EXTENSION_POINTS.md",
      `| \`uploads\` | uploads | stable | ${DESCRIPTION} |`,
    ],
    ["gato/README.md", `| ${DESCRIPTION}: the \`Upload\` model`],
  ])("in the module table of %s", (file, row) => {
    expect(fs.readFileSync(path.join(repoRoot, file), "utf8")).toContain(row);
  });

  it("in the state of this repository", () => {
    expect(state.modules.uploads.manifest.description).toBe(DESCRIPTION);
  });
});
