import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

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

const repositoryRoot = findRepositoryRoot(import.meta.dirname);

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(repositoryRoot ?? "", path), "utf8"));
}

describe.runIf(repositoryRoot !== null)(
  "the compatibility stubs in the repository",
  () => {
    it("kit/kit.json is the stub with the version of gato/gato.json and kitFormat 14", () => {
      expect(readJson("kit/kit.json")).toStrictEqual({
        version: readJson("gato/gato.json").version,
        repo: "https://github.com/webamigos/gatojs.git",
        kitFormat: 14,
        kitOnly: ["**"],
        placeholders: {
          projectName: "Gato Project",
          projectSlug: "gato-project",
          projectSnake: "gato_project",
        },
        placeholderFiles: [],
        generatedFiles: [],
        managedFiles: [],
      });
    });

    it("kit/modules holds one stub per gato/modules manifest", () => {
      expect(
        readdirSync(join(repositoryRoot ?? "", "kit/modules")).sort(),
      ).toEqual(readdirSync(join(repositoryRoot ?? "", "gato/modules")).sort());
    });

    it.each([
      "api-keys",
      "audit-logs",
      "core",
      "encryption",
      "jobs",
      "legal",
      "uploads",
    ])(
      "kit/modules/%s.json has exactly name, version, description and requires",
      (name) => {
        expect(
          Object.keys(readJson(`kit/modules/${name}.json`)).sort(),
        ).toStrictEqual(["description", "name", "requires", "version"]);
      },
    );

    it("kit/modules/core.json repeats the core fields of gato/modules/core.json", () => {
      const real = readJson("gato/modules/core.json");
      expect(readJson("kit/modules/core.json")).toStrictEqual({
        name: real.name,
        version: real.version,
        description: real.description,
        requires: real.requires,
      });
    });

    it("kit/modules/jobs.json repeats the jobs fields of gato/modules/jobs.json", () => {
      const real = readJson("gato/modules/jobs.json");
      expect(readJson("kit/modules/jobs.json")).toStrictEqual({
        name: "jobs",
        version: real.version,
        description: real.description,
        requires: real.requires,
      });
    });
  },
);
