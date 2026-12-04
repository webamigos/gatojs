import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSourceConfig, readSourceManifests } from "../config.js";
import type { ModuleManifest } from "../../manifest/schema.js";
import type { SourceConfig } from "../config.js";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "gato-source-config-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function put(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(
    join(dir, path),
    typeof value === "string" ? value : JSON.stringify(value, null, 2),
  );
}

function without(
  value: Record<string, unknown>,
  ...keys: string[]
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  );
}

const gatoJson = {
  version: "0.60.0",
  repo: "https://github.com/webamigos/gatojs.git",
  gatoFormat: 13,
  gatoOnly: ["gato/**", "kit/**", ".wa/**", "scripts/gato/**"],
  placeholders: {
    projectName: "Gato Project",
    projectSlug: "gato-project",
    projectSnake: "gato_project",
  },
  placeholderFiles: ["README.md"],
  generatedFiles: ["src/modules.generated.ts"],
  managedFiles: ["package.json", "package-lock.json"],
  seedFiles: ["src/app/page.tsx"],
};

const legacyKitJson = {
  version: "0.59.0",
  repo: "https://github.com/webamigos/gatojs.git",
  kitFormat: 12,
  kitOnly: ["kit/**"],
  placeholders: {
    projectName: "Gato Project",
    projectSlug: "gato-project",
    projectSnake: "gato_project",
  },
  placeholderFiles: ["README.md", "package.json"],
  generatedFiles: ["src/modules.client.generated.ts"],
  managedFiles: ["package-lock.json"],
  seedFiles: ["README.md"],
};

const stubKitJson = {
  version: "0.0.1",
  repo: "https://github.com/webamigos/gatojs.git",
  kitFormat: 13,
  kitOnly: ["**"],
  placeholders: {
    projectName: "Gato Project",
    projectSlug: "gato-project",
    projectSnake: "gato_project",
  },
  placeholderFiles: [],
  generatedFiles: [],
  managedFiles: [],
};

describe("readSourceConfig", () => {
  it("reads a checkout with only gato/gato.json from that file", async () => {
    await put("gato/gato.json", gatoJson);
    const expected: SourceConfig = {
      version: "0.60.0",
      repo: "https://github.com/webamigos/gatojs.git",
      gatoFormat: 13,
      gatoOnly: ["gato/**", "kit/**", ".wa/**", "scripts/gato/**"],
      placeholders: {
        projectName: "Gato Project",
        projectSlug: "gato-project",
        projectSnake: "gato_project",
      },
      placeholderFiles: ["README.md"],
      generatedFiles: ["src/modules.generated.ts"],
      managedFiles: ["package.json", "package-lock.json"],
      seedFiles: ["src/app/page.tsx"],
    };
    expect(await readSourceConfig(dir)).toEqual(expected);
  });

  it("maps a legacy kit/kit.json to gatoFormat and gatoOnly without the kit keys", async () => {
    await put("kit/kit.json", legacyKitJson);
    expect(await readSourceConfig(dir)).toEqual({
      version: "0.59.0",
      repo: "https://github.com/webamigos/gatojs.git",
      gatoFormat: 12,
      gatoOnly: ["kit/**"],
      placeholders: {
        projectName: "Gato Project",
        projectSlug: "gato-project",
        projectSnake: "gato_project",
      },
      placeholderFiles: ["README.md", "package.json"],
      generatedFiles: ["src/modules.client.generated.ts"],
      managedFiles: ["package-lock.json"],
      seedFiles: ["README.md"],
    });
  });

  it("reads a legacy kit/kit.json without kitFormat as format 1 with no seed files", async () => {
    await put("kit/kit.json", without(legacyKitJson, "kitFormat", "seedFiles"));
    const config = await readSourceConfig(dir);
    expect(config.gatoFormat).toBe(1);
    expect(config.gatoOnly).toEqual(["kit/**"]);
    expect(config.seedFiles).toEqual([]);
  });

  it("prefers gato/gato.json over the kit/kit.json stub in the same checkout", async () => {
    await put("gato/gato.json", gatoJson);
    await put("kit/kit.json", stubKitJson);
    const config = await readSourceConfig(dir);
    expect(config.version).toBe("0.60.0");
    expect(config.gatoFormat).toBe(13);
    expect(config.gatoOnly).toEqual([
      "gato/**",
      "kit/**",
      ".wa/**",
      "scripts/gato/**",
    ]);
    expect(config.placeholderFiles).toEqual(["README.md"]);
  });

  it("never reads a broken kit/kit.json when gato/gato.json exists", async () => {
    await put("gato/gato.json", gatoJson);
    await put("kit/kit.json", "{ not json");
    expect((await readSourceConfig(dir)).version).toBe("0.60.0");
  });

  it("a checkout with neither file is not a GatoJS checkout", async () => {
    await expect(readSourceConfig(dir)).rejects.toThrow(
      new Error(`No gato/gato.json in ${dir}; this is not a GatoJS checkout`),
    );
  });

  it("refuses a lone kit/kit.json at format 13 as a compatibility stub", async () => {
    await put("kit/kit.json", stubKitJson);
    await expect(readSourceConfig(dir)).rejects.toThrow(
      new Error(
        `kit/kit.json in ${dir} is a compatibility stub (format 13); this checkout has no gato/gato.json`,
      ),
    );
  });

  it("refuses a lone kit/kit.json above format 13 naming its format", async () => {
    await put("kit/kit.json", { ...stubKitJson, kitFormat: 14 });
    await expect(readSourceConfig(dir)).rejects.toThrow(
      new Error(
        `kit/kit.json in ${dir} is a compatibility stub (format 14); this checkout has no gato/gato.json`,
      ),
    );
  });

  it("still reads a legacy kit/kit.json at format 12 with a stub-like kitOnly", async () => {
    await put("kit/kit.json", { ...stubKitJson, kitFormat: 12 });
    const config = await readSourceConfig(dir);
    expect(config.gatoFormat).toBe(12);
    expect(config.gatoOnly).toEqual(["**"]);
    expect(config.version).toBe("0.0.1");
  });

  it("rejects a gato/gato.json written with the legacy keys", async () => {
    await put("gato/gato.json", {
      ...without(gatoJson, "gatoFormat", "gatoOnly"),
      kitFormat: 13,
      kitOnly: ["kit/**"],
    });
    await expect(readSourceConfig(dir)).rejects.toThrow();
  });

  it("rejects a legacy kit/kit.json without placeholders", async () => {
    await put("kit/kit.json", without(legacyKitJson, "placeholders"));
    await expect(readSourceConfig(dir)).rejects.toThrow();
  });

  it("rejects a gato/gato.json that is not JSON", async () => {
    await put("gato/gato.json", "{ not json");
    await expect(readSourceConfig(dir)).rejects.toThrow();
  });

  it("does not fall back to kit/kit.json when gato is a file", async () => {
    await put("gato", "not a directory");
    await put("kit/kit.json", legacyKitJson);
    await expect(readSourceConfig(dir)).rejects.toMatchObject({
      code: "ENOTDIR",
    });
  });

  it("defaults seedFiles to an empty list in gato/gato.json", async () => {
    await put("gato/gato.json", without(gatoJson, "seedFiles"));
    expect((await readSourceConfig(dir)).seedFiles).toEqual([]);
  });

  it("does not mask a read error other than a missing file", async () => {
    await mkdir(join(dir, "gato/gato.json"), { recursive: true });
    const error = await readSourceConfig(dir).then(
      () => null,
      (caught: Error) => caught,
    );
    expect(error?.message).toContain("EISDIR");
    expect(error?.message).not.toContain("No gato/gato.json");
  });
});

describe("readSourceManifests", () => {
  const manifest = (name: string, description: string) => ({
    name,
    version: "1.0.0",
    description,
  });

  it("reads gato/modules when gato/gato.json exists and ignores the kit/modules stubs", async () => {
    await put("gato/gato.json", gatoJson);
    await put("gato/modules/core.json", manifest("core", "Core (real)"));
    await put("gato/modules/jobs.json", manifest("jobs", "Jobs (real)"));
    await put("kit/kit.json", stubKitJson);
    await put("kit/modules/core.json", manifest("core", "Core (stub)"));
    await put("kit/modules/jobs.json", manifest("jobs", "Jobs (stub)"));
    await put("kit/modules/stale.json", manifest("stale", "Stale (stub)"));
    const manifests = await readSourceManifests(dir);
    expect(
      manifests.map((entry: ModuleManifest) => [entry.name, entry.description]),
    ).toEqual([
      ["core", "Core (real)"],
      ["jobs", "Jobs (real)"],
    ]);
  });

  it("reads kit/modules for a legacy checkout", async () => {
    await put("kit/kit.json", legacyKitJson);
    await put("kit/modules/core.json", manifest("core", "Core (legacy)"));
    await put("kit/modules/demo.json", manifest("demo", "Demo (legacy)"));
    const manifests = await readSourceManifests(dir);
    expect(
      manifests.map((entry: ModuleManifest) => [entry.name, entry.description]),
    ).toEqual([
      ["core", "Core (legacy)"],
      ["demo", "Demo (legacy)"],
    ]);
  });

  it("puts core first, then the other modules alphabetically, and skips non-JSON files", async () => {
    await put("gato/gato.json", gatoJson);
    await put("gato/modules/alpha.json", manifest("alpha", "Alpha"));
    await put("gato/modules/zeta.json", manifest("zeta", "Zeta"));
    await put("gato/modules/core.json", manifest("core", "Core"));
    await put("gato/modules/README.md", "# modules");
    const manifests = await readSourceManifests(dir);
    expect(manifests.map((entry: ModuleManifest) => entry.name)).toEqual([
      "core",
      "alpha",
      "zeta",
    ]);
  });

  it("applies the manifest schema defaults", async () => {
    await put("gato/gato.json", gatoJson);
    await put("gato/modules/core.json", manifest("core", "Core"));
    const [core] = await readSourceManifests(dir);
    expect(core?.requires).toEqual([]);
    expect(core?.files).toEqual([]);
    expect(core?.version).toBe("1.0.0");
  });

  it("names the gato/modules file whose name differs from the file name", async () => {
    await put("gato/gato.json", gatoJson);
    await put("gato/modules/x.json", manifest("y", "Mismatch"));
    await expect(readSourceManifests(dir)).rejects.toThrow(
      new Error('gato/modules/x.json: name "y" does not match the file name'),
    );
  });

  it("names the kit/modules file whose name differs from the file name in a legacy checkout", async () => {
    await put("kit/kit.json", legacyKitJson);
    await put("kit/modules/x.json", manifest("y", "Mismatch"));
    await expect(readSourceManifests(dir)).rejects.toThrow(
      new Error('kit/modules/x.json: name "y" does not match the file name'),
    );
  });

  it("does not check the kit/modules stubs when gato/gato.json exists", async () => {
    await put("gato/gato.json", gatoJson);
    await put("gato/modules/core.json", manifest("core", "Core"));
    await put("kit/modules/x.json", manifest("y", "Mismatched stub"));
    const manifests = await readSourceManifests(dir);
    expect(manifests.map((entry: ModuleManifest) => entry.name)).toEqual([
      "core",
    ]);
  });

  it("a checkout with neither file is not a GatoJS checkout", async () => {
    await expect(readSourceManifests(dir)).rejects.toHaveProperty(
      "message",
      `No gato/gato.json in ${dir}; this is not a GatoJS checkout`,
    );
  });

  it("does not fall back to kit/modules when gato is a file", async () => {
    await put("gato", "not a directory");
    await put("kit/kit.json", legacyKitJson);
    await put("kit/modules/core.json", manifest("core", "Core (legacy)"));
    await expect(readSourceManifests(dir)).rejects.toMatchObject({
      code: "ENOTDIR",
    });
  });

  it("rejects a manifest without a description", async () => {
    await put("gato/gato.json", gatoJson);
    await put("gato/modules/core.json", { name: "core", version: "1.0.0" });
    await expect(readSourceManifests(dir)).rejects.toThrow();
  });
});
