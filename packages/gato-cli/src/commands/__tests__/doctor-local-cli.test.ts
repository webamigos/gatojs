import { mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { doctorLocalCli } from "../doctor.js";

const NOT_DECLARED =
  "gato-cli is not in package.json, so npx can download a stranger's package named gato. Run: npm install -D gato-cli@latest";
const NOT_INSTALLED =
  "node_modules/.bin/gato is missing, so npx can download a stranger's package named gato. Run: npm install";

const DEV = '{ "devDependencies": { "gato-cli": "^1.0.0" } }\n';
const PROD = '{ "dependencies": { "gato-cli": "^1.0.0" } }\n';
const WITHOUT = '{ "devDependencies": { "vitest": "^4" } }\n';
const BIN = "node_modules/.bin/gato";

let dir: string;

beforeEach(async () => {
  dir = await makeTempDir();
});

afterEach(removeTempDirs);

async function put(relative: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, relative)), { recursive: true });
  await writeFile(join(dir, relative), content);
}

async function linkBin(target: string): Promise<void> {
  await mkdir(join(dir, "node_modules/.bin"), { recursive: true });
  await symlink(target, join(dir, BIN));
}

async function lines(): Promise<string[]> {
  const logged: string[] = [];
  await doctorLocalCli({
    projectDir: dir,
    log: (line) => {
      logged.push(line);
    },
  });
  return logged;
}

describe("doctorLocalCli", () => {
  it.each([
    ["devDependencies", DEV],
    ["dependencies", PROD],
  ])("prints nothing for an installed gato-cli in %s", async (_name, pkg) => {
    await put("package.json", pkg);
    await put("node_modules/gato-cli/dist/gato.mjs", "cli\n");
    await linkBin("../gato-cli/dist/gato.mjs");
    expect(await lines()).toEqual([]);
  });

  it("reports a project without gato-cli in package.json", async () => {
    await put("package.json", WITHOUT);
    await put(BIN, "bin\n");
    expect(await lines()).toEqual([NOT_DECLARED]);
  });

  it("reports a directory without package.json", async () => {
    expect(await lines()).toEqual([NOT_DECLARED]);
  });

  it("reports a declared gato-cli without the bin", async () => {
    await put("package.json", DEV);
    expect(await lines()).toEqual([NOT_INSTALLED]);
  });

  it("prints nothing for a package.json with conflict markers and no bin", async () => {
    await put(
      "package.json",
      '{\n  "devDependencies": {\n<<<<<<< project\n    "yaml": "^9.0.0"\n=======\n    "yaml": "^2.1.0"\n>>>>>>> v0.2.0\n  }\n}\n',
    );
    expect(await lines()).toEqual([]);
  });

  it("counts a dangling bin link as not installed", async () => {
    await put("package.json", DEV);
    await linkBin("../gato-cli/dist/gato.mjs");
    expect(await lines()).toEqual([NOT_INSTALLED]);
  });

  it("prints nothing in the GatoJS repository with the bin", async () => {
    await put("package.json", WITHOUT);
    await put("packages/gato-cli/package.json", '{ "name": "gato-cli" }\n');
    await put(BIN, "bin\n");
    expect(await lines()).toEqual([]);
  });

  it("reports the missing bin in the GatoJS repository", async () => {
    await put("package.json", WITHOUT);
    await put("packages/gato-cli/package.json", '{ "name": "gato-cli" }\n');
    expect(await lines()).toEqual([NOT_INSTALLED]);
  });
});
