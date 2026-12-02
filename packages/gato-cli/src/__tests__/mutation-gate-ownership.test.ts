// @vitest-environment node
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "./helpers.js";

// WHY: tests spawn git or build projects through subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const run = promisify(execFile);
const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);
const TIMEOUT = 180_000;

afterEach(removeTempDirs);

describe.runIf(existsSync(join(repoRoot, "gato/gato.json")))(
  "a project assembled from the GatoJS repository",
  () => {
    it(
      "has no mutation-gate.json and runs the gate script in light mode",
      async () => {
        const { create } = await import("../commands/create.js");
        const target = join(await makeTempDir(), "app");
        await create({
          target,
          kitDir: repoRoot,
          modules: [],
          locales: null,
          title: null,
          adminEmail: null,
          yes: true,
          setup: false,
          install: false,
          git: false,
          runner: async () => {},
          prompter: {
            ask: async (_question, fallback) => fallback,
            confirm: async (_question, fallback) => fallback,
            select: async (_question, choices) =>
              choices
                .filter((choice) => choice.checked)
                .map((choice) => choice.value),
          },
          log: () => {},
        });

        expect(existsSync(join(target, "mutation-gate.json"))).toBe(false);
        expect(existsSync(join(target, "scripts/mutation-gate.ts"))).toBe(true);

        const gate = await run(
          join(repoRoot, "node_modules/.bin/tsx"),
          [join(target, "scripts/mutation-gate.ts")],
          {
            cwd: target,
            env: { ...process.env, NODE_PATH: join(repoRoot, "node_modules") },
          },
        );
        expect(gate.stdout).toBe(
          "Mutation gate: no critical files in mutation-gate.project.json (task mode: light); nothing to check.\n",
        );
      },
      TIMEOUT,
    );
  },
);
