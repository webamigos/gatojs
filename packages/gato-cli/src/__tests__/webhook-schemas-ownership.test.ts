// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "./helpers.js";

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
      "gets the released webhook schemas and an empty file of its own",
      async () => {
        const { create } = await import("../commands/create.js");
        const target = join(await makeTempDir(), "app");
        await create({
          target,
          kitDir: repoRoot,
          modules: [],
          locales: null,
          defaultLocale: null,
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

        expect(existsSync(join(target, "webhook-schemas.gato.json"))).toBe(
          true,
        );
        expect(
          readFileSync(join(target, "webhook-schemas.gato.json"), "utf8"),
        ).toBe(
          readFileSync(join(repoRoot, "webhook-schemas.gato.json"), "utf8"),
        );
        expect(
          readFileSync(join(target, "webhook-schemas.project.json"), "utf8"),
        ).toBe("{}\n");
        const state = readFileSync(join(target, ".gato/state.json"), "utf8");
        expect(state).toContain('"webhook-schemas.gato.json"');
        expect(state).not.toContain("webhook-schemas.project.json");
      },
      TIMEOUT,
    );
  },
);
