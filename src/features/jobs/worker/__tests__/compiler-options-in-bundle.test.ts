// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";
import { workerBuildOptions } from "../esbuild-options";

const TSCONFIG = {
  compilerOptions: { target: "ES2017", paths: { "@/*": ["./src/*"] } },
};

const ERROR_SOURCE = `
class Base {
  constructor() {
    Object.assign(this, { cause: "timeout" });
  }
}
export class Child extends Base {
  cause: unknown;
}
`;

let root: string;

async function causeSeenBy(importPath: string): Promise<string> {
  const outfile = path.join(root, "worker.mjs");
  await build({
    ...workerBuildOptions({ root, outfile }),
    entryPoints: undefined,
    stdin: {
      contents: `import { Child } from "${importPath}"; process.stdout.write(String(new Child().cause));`,
      resolveDir: path.join(root, "src"),
      sourcefile: "entry.ts",
      loader: "ts",
    },
    logLevel: "silent",
  });
  const { status, stdout, stderr } = spawnSync(process.execPath, [outfile], {
    encoding: "utf8",
    timeout: 10_000,
  });
  expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
  return stdout;
}

// WHY: a project of its own keeps the test true when the tsconfig.json of the app changes.
beforeAll(() => {
  root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "worker-options-")));
  mkdirSync(path.join(root, "src/lib"), { recursive: true });
  writeFileSync(path.join(root, "tsconfig.json"), JSON.stringify(TSCONFIG));
  writeFileSync(path.join(root, "src/lib/child-error.ts"), ERROR_SOURCE);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

it.each(["./lib/child-error", "@/lib/child-error"])(
  "a class loaded through %s follows the class fields of tsconfig.json",
  async (importPath) => {
    await expect(causeSeenBy(importPath)).resolves.toBe("timeout");
  },
);
