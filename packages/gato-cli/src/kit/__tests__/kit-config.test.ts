import { existsSync } from "node:fs";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  kitConfigSchema,
  readKitConfig,
  readKitManifests,
} from "../kit-config.js";
import { readSourceConfig } from "../../source/config.js";

const fixturesDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../__tests__/fixtures",
);
const fixtureKit = join(fixturesDir, "kit-legacy");
const badKit = join(fixturesDir, "kit-bad-name");

let tmp: string;

beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "wa-kit-config-"));
});

afterEach(async () => {
  await rm(tmp, { recursive: true, force: true });
});

describe("readKitConfig", () => {
  it("czyta kit/kit.json z fixture", async () => {
    const config = await readKitConfig(fixtureKit);
    expect(config.version).toBe("0.1.0");
    expect(config.repo).toBe("https://github.com/webamigos/wa-kit.git");
    expect(config.placeholders).toEqual({
      projectName: "WA App",
      projectSlug: "wa-app",
      projectSnake: "wa_app",
    });
    expect(config.managedFiles).toEqual(["package.json", "package-lock.json"]);
    expect(config.generatedFiles).toEqual([
      "src/modules.generated.ts",
      "src/modules.client.generated.ts",
      "src/i18n/locales.generated.ts",
    ]);
    expect(config.kitOnly).toHaveLength(9);
    expect(config.kitOnly).toContain(".gato/**");
    expect(config.placeholderFiles).toHaveLength(10);
  });

  it("brak kit/kit.json zglasza katalog i to, ze to nie repozytorium wa-kit", async () => {
    await expect(readKitConfig(tmp)).rejects.toThrow(
      `No kit/kit.json in ${tmp} — this is not a GatoJS repository`,
    );
  });

  it("plik bez placeholderFiles konczy sie bledem walidacji", async () => {
    const raw = JSON.parse(
      await readFile(join(fixtureKit, "kit/kit.json"), "utf8"),
    );
    delete raw.placeholderFiles;
    await mkdir(join(tmp, "kit"), { recursive: true });
    await writeFile(join(tmp, "kit/kit.json"), JSON.stringify(raw));
    await expect(readKitConfig(tmp)).rejects.toThrow();
  });

  it("plik bez placeholders konczy sie bledem walidacji", async () => {
    const raw = JSON.parse(
      await readFile(join(fixtureKit, "kit/kit.json"), "utf8"),
    );
    delete raw.placeholders;
    await mkdir(join(tmp, "kit"), { recursive: true });
    await writeFile(join(tmp, "kit/kit.json"), JSON.stringify(raw));
    await expect(readKitConfig(tmp)).rejects.toThrow();
  });

  it("blad inny niz brak pliku nie jest maskowany", async () => {
    await mkdir(join(tmp, "kit/kit.json"), { recursive: true });
    const error = await readKitConfig(tmp).then(
      () => null,
      (e: Error) => e,
    );
    expect(error?.message).toContain("EISDIR");
    expect(error?.message).not.toContain("No kit/kit.json");
  });

  it("niepoprawny typ wersji odrzucony przez kitConfigSchema", () => {
    expect(kitConfigSchema.safeParse({ version: 1 }).success).toBe(false);
  });
});

describe("readKitConfig: kitFormat and seedFiles", () => {
  async function writeKitJson(edit: (raw: Record<string, unknown>) => void) {
    const raw = JSON.parse(
      await readFile(join(fixtureKit, "kit/kit.json"), "utf8"),
    ) as Record<string, unknown>;
    edit(raw);
    await mkdir(join(tmp, "kit"), { recursive: true });
    await writeFile(join(tmp, "kit/kit.json"), JSON.stringify(raw));
  }

  it("reads kitFormat 2 and empty seedFiles from the fixture kit", async () => {
    const config = await readKitConfig(fixtureKit);
    expect(config.kitFormat).toBe(2);
    expect(config.seedFiles).toEqual([]);
  });

  it("a kit released before kitFormat existed reads as format 1 without seed files", async () => {
    await writeKitJson((raw) => {
      delete raw.kitFormat;
      delete raw.seedFiles;
    });
    const config = await readKitConfig(tmp);
    expect(config.kitFormat).toBe(1);
    expect(config.seedFiles).toEqual([]);
  });

  it("keeps the listed seed files", async () => {
    await writeKitJson((raw) => {
      raw.seedFiles = ["README.md", "src/app/page.tsx"];
    });
    expect((await readKitConfig(tmp)).seedFiles).toEqual([
      "README.md",
      "src/app/page.tsx",
    ]);
  });

  it.each([[0], [-1], [1.5], ["2"]])(
    "kitFormat %j is rejected",
    async (kitFormat) => {
      await writeKitJson((raw) => {
        raw.kitFormat = kitFormat;
      });
      await expect(readKitConfig(tmp)).rejects.toThrow();
    },
  );

  it("seedFiles with a non-string entry is rejected", async () => {
    await writeKitJson((raw) => {
      raw.seedFiles = ["README.md", 5];
    });
    await expect(readKitConfig(tmp)).rejects.toThrow();
  });
});

describe("readKitManifests", () => {
  it("ignoruje pliki spoza .json w kit/modules", async () => {
    const copy = join(tmp, "kit-copy");
    await cp(fixtureKit, copy, { recursive: true });
    await writeFile(join(copy, "kit/modules/README.md"), "# modules");
    const manifests = await readKitManifests(copy);
    expect(manifests.map((m) => m.name)).toEqual([
      "core",
      "demo",
      "needs-demo",
    ]);
  });

  it("core pierwszy, potem alfabetycznie mimo innej kolejnosci plikow", async () => {
    expect((await readKitManifests(fixtureKit)).map((m) => m.name)).toEqual([
      "core",
      "demo",
      "needs-demo",
    ]);
  });

  it("core pozostaje pierwszy, gdy inny modul sortuje sie alfabetycznie przed nim", async () => {
    await cp(fixtureKit, tmp, { recursive: true });
    await writeFile(
      join(tmp, "kit/modules/alpha.json"),
      JSON.stringify({ name: "alpha", version: "0.5.0", description: "Alpha" }),
    );
    expect((await readKitManifests(tmp)).map((m) => m.name)).toEqual([
      "core",
      "alpha",
      "demo",
      "needs-demo",
    ]);
  });

  it("zwraca pola manifestu z domyslnymi wartosciami", async () => {
    const [core, demo] = await readKitManifests(fixtureKit);
    expect(core?.requires).toEqual([]);
    expect(core?.version).toBe("0.2.0");
    expect(demo?.dependencies).toEqual({ "left-pad": "^1.3.0" });
    expect(demo?.env).toEqual([
      { name: "DEMO_TOKEN", example: "{{projectSlug}}_demo_" },
      {
        name: "DEMO_SECRET",
        example: "demo-secret-example",
        generate: "secret-64",
      },
    ]);
    expect(demo?.schemaRelations).toEqual([
      { model: "User", field: "demos Demo[]" },
    ]);
    expect(demo?.compose).toBe("src/features/demo/compose.yml");
  });

  it("name rozne od nazwy pliku zglasza blad z nazwa pliku", async () => {
    await expect(readKitManifests(badKit)).rejects.toThrow(
      'kit/modules/demo.json: name "inny" does not match the file name',
    );
  });
});

function findRepositoryRoot(start: string): string | null {
  let dir = resolve(start);
  while (!existsSync(join(dir, "gato/gato.json"))) {
    const parent = dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
  return dir;
}

describe("the repository's own gato/gato.json", () => {
  const repositoryRoot = findRepositoryRoot(import.meta.dirname) ?? "";

  it("is format 13", async () => {
    expect((await readSourceConfig(repositoryRoot)).gatoFormat).toBe(13);
  });

  it.each([
    "kit/**",
    ".wa/**",
    "gato/**",
    "scripts/gato/**",
    ".gato/state.json",
    ".github/workflows/gatojs.yml",
    ".github/workflows/gatojs-mutation.yml",
  ])("keeps %s out of the projects through gatoOnly", async (pattern) => {
    expect((await readSourceConfig(repositoryRoot)).gatoOnly).toContain(
      pattern,
    );
  });

  it.each([".gato/**", ".wa/kit.json", ".github/workflows/kit.yml"])(
    "does not list %s in gatoOnly",
    async (pattern) => {
      expect((await readSourceConfig(repositoryRoot)).gatoOnly).not.toContain(
        pattern,
      );
    },
  );
});
