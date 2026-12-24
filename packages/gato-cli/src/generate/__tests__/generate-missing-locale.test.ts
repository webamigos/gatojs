import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { generate } from "../index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const tmpDirs: string[] = [];

const LOCALES_FILE = "src/i18n/locales.generated.ts";
const MESSAGES_TYPE_FILE = "src/i18n/messages.generated.ts";
const SERVER_REGISTRY = "src/server-registry.generated.ts";
const MODULES_FILE = "src/modules.generated.ts";

async function copyFixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-generate-missing-locale-"));
  tmpDirs.push(dir);
  await cp(join(fixturesDir, "minimal"), dir, { recursive: true });
  return dir;
}

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function read(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function setState(
  dir: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const path = join(dir, ".gato/state.json");
  const state = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...state, ...patch }, null, 2));
}

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("generate: a configured locale without its core message file", () => {
  it("fails naming src/app/messages/de.json and the fill command", async () => {
    const dir = await copyFixture();
    await setState(dir, { locales: ["de", "en"], defaultLocale: "en" });
    await put(dir, "src/app/messages/en.json", "{}\n");

    await expect(generate(dir)).rejects.toThrow(
      "Missing src/app/messages/de.json: run npx gato locales fill de",
    );
  });

  it("writes no generated file and leaves .env.example as it was", async () => {
    const dir = await copyFixture();
    await setState(dir, { locales: ["de", "en"], defaultLocale: "en" });
    await put(dir, "src/app/messages/en.json", "{}\n");
    const envBefore = await read(dir, ".env.example");

    await expect(generate(dir)).rejects.toThrow(
      "Missing src/app/messages/de.json",
    );

    for (const file of [
      LOCALES_FILE,
      MESSAGES_TYPE_FILE,
      SERVER_REGISTRY,
      MODULES_FILE,
    ]) {
      await expect(read(dir, file)).rejects.toThrow(/ENOENT/);
    }
    expect(await read(dir, ".env.example")).toBe(envBefore);
  });

  it("names a region locale pt-BR in the path and the command", async () => {
    const dir = await copyFixture();
    await setState(dir, { locales: ["en", "pt-BR"], defaultLocale: "en" });
    await put(dir, "src/app/messages/en.json", "{}\n");

    await expect(generate(dir)).rejects.toThrow(
      "Missing src/app/messages/pt-BR.json: run npx gato locales fill pt-BR",
    );
  });

  it("names the missing locale, not one whose file is present", async () => {
    const dir = await copyFixture();
    await setState(dir, { locales: ["pl", "en", "fr"], defaultLocale: "pl" });
    await put(dir, "src/app/messages/en.json", "{}\n");
    await put(dir, "src/app/messages/pl.json", "{}\n");

    await expect(generate(dir)).rejects.toThrow(
      "Missing src/app/messages/fr.json: run npx gato locales fill fr",
    );
  });

  it("succeeds once src/app/messages/de.json exists and writes the de loader", async () => {
    const dir = await copyFixture();
    await setState(dir, { locales: ["de", "en"], defaultLocale: "en" });
    await put(dir, "src/app/messages/en.json", "{}\n");
    await put(dir, "src/app/messages/de.json", "{}\n");

    await generate(dir);

    expect(await read(dir, LOCALES_FILE)).toContain(
      'export const locales = ["de", "en"] as const;',
    );
    expect(await read(dir, SERVER_REGISTRY)).toContain(
      '  de: () => import("@/app/messages/de.json").then((m) => m.default),',
    );
  });
});
