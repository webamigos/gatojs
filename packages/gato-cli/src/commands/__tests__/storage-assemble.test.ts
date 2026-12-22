// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";

// WHY: assembling a project copies the whole source tree; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../..",
);

afterEach(removeTempDirs);

async function assemble(modules: string[]): Promise<string> {
  const { create } = await import("../create.js");
  const target = join(await makeTempDir(), "app");
  await create({
    target,
    kitDir: repoRoot,
    modules,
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
  return target;
}

function installedModules(target: string): string[] {
  const state = JSON.parse(
    readFileSync(join(target, ".gato/state.json"), "utf8"),
  ) as { modules: Record<string, unknown> };
  return Object.keys(state.modules).sort();
}

describe.runIf(existsSync(join(repoRoot, "gato/gato.json")))(
  "assembling a project with the storage module",
  () => {
    it("create --modules uploads installs storage next to uploads and core", async () => {
      const target = await assemble(["uploads"]);

      expect(installedModules(target)).toEqual(["core", "storage", "uploads"]);
      expect(existsSync(join(target, "src/features/storage/module.ts"))).toBe(
        true,
      );
      expect(existsSync(join(target, "docker/storage.compose.yml"))).toBe(true);
      expect(existsSync(join(target, "docker/uploads.compose.yml"))).toBe(
        false,
      );
    });

    it("create --modules storage installs only storage and core, without uploads files", async () => {
      const target = await assemble(["storage"]);

      expect(installedModules(target)).toEqual(["core", "storage"]);
      expect(existsSync(join(target, "src/features/storage/api.ts"))).toBe(
        true,
      );
      expect(existsSync(join(target, "src/features/uploads"))).toBe(false);
      expect(existsSync(join(target, "src/app/api/uploads"))).toBe(false);
      expect(existsSync(join(target, "prisma/schema/uploads.prisma"))).toBe(
        false,
      );
    });

    it("a storage-only project carries the storage env block and the S3 client, and no uploads dependencies", async () => {
      const target = await assemble(["storage"]);
      const packageJson = JSON.parse(
        readFileSync(join(target, "package.json"), "utf8"),
      ) as { dependencies: Record<string, string> };
      const envExample = readFileSync(join(target, ".env.example"), "utf8");

      expect(packageJson.dependencies["@aws-sdk/client-s3"]).toBe("^3.1194.0");
      expect(packageJson.dependencies).not.toHaveProperty("sharp");
      expect(packageJson.dependencies).not.toHaveProperty("file-type");
      expect(envExample).toContain("# storage\nSTORAGE_PROVIDER=local\n");
      expect(envExample).toContain("S3_BUCKET=app-uploads\n");
    });
  },
);
