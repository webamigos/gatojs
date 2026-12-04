import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readState } from "../../manifest/state.js";
import { stateSync } from "../state-sync.js";

const fixtureKit = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../__tests__/fixtures/source",
);

let kitDir: string;

beforeEach(async () => {
  kitDir = await mkdtemp(join(tmpdir(), "wa-kit-sync-"));
  await cp(fixtureKit, kitDir, { recursive: true });
});

afterEach(async () => {
  await rm(kitDir, { recursive: true, force: true });
});

describe("stateSync", () => {
  it("pierwsze wywolanie zapisuje stan i zwraca changed true, drugie changed false", async () => {
    expect(await stateSync(kitDir)).toEqual({ changed: true });
    expect(Object.keys((await readState(kitDir)).modules)).toEqual([
      "core",
      "demo",
      "needs-demo",
    ]);
    expect(await stateSync(kitDir)).toEqual({ changed: false });
  });

  it("zapisuje wersje kitu, repo, projekt i locales z konfiguracji", async () => {
    await stateSync(kitDir);
    const state = JSON.parse(
      await readFile(join(kitDir, ".gato/state.json"), "utf8"),
    );
    expect(Object.keys(state)).toEqual([
      "gatoVersion",
      "gatoRepo",
      "gatoFormat",
      "project",
      "locales",
      "modules",
      "projectModules",
      "ejected",
    ]);
    expect(state.gatoVersion).toBe("0.1.0");
    expect(state.gatoRepo).toBe("https://github.com/webamigos/wa-kit.git");
    expect(state.project).toEqual({
      name: "Gato Project",
      slug: "gato-project",
    });
    expect(state.locales).toEqual(["pl", "en"]);
  });

  it("wersje modulow pochodza z manifestow, a nie z wersji kitu", async () => {
    await stateSync(kitDir);
    const { modules } = await readState(kitDir);
    expect(modules["core"]?.version).toBe("0.2.0");
    expect(modules["demo"]?.version).toBe("0.3.0");
    expect(modules["needs-demo"]?.version).toBe("0.4.0");
    expect(modules["demo"]?.manifest.version).toBe("0.3.0");
    expect(modules["demo"]?.manifest.requires).toEqual([]);
    expect(modules["needs-demo"]?.manifest.requires).toEqual(["demo"]);
  });

  it("files kazdego modulu jest pustym obiektem", async () => {
    await stateSync(kitDir);
    const { modules } = await readState(kitDir);
    expect(modules["core"]?.files).toEqual({});
    expect(modules["demo"]?.files).toEqual({});
    expect(modules["needs-demo"]?.files).toEqual({});
  });

  it("drugie wywolanie zostawia plik bajtowo bez zmian", async () => {
    await stateSync(kitDir);
    const first = await readFile(join(kitDir, ".gato/state.json"), "utf8");
    await stateSync(kitDir);
    expect(await readFile(join(kitDir, ".gato/state.json"), "utf8")).toBe(
      first,
    );
  });

  it("zmiana wersji modulu w kicie daje changed true i nowa wersje w stanie", async () => {
    await stateSync(kitDir);
    await writeFile(
      join(kitDir, "gato/modules/demo.json"),
      JSON.stringify({ name: "demo", version: "0.9.0", description: "Demo" }),
    );
    expect(await stateSync(kitDir)).toEqual({ changed: true });
    expect((await readState(kitDir)).modules["demo"]?.version).toBe("0.9.0");
    expect(await stateSync(kitDir)).toEqual({ changed: false });
  });

  it("a directory with neither gato/gato.json nor kit/kit.json fails and writes no state", async () => {
    const empty = await mkdtemp(join(tmpdir(), "wa-kit-sync-empty-"));
    try {
      await expect(stateSync(empty)).rejects.toHaveProperty(
        "message",
        `No gato/gato.json in ${empty}; this is not a GatoJS checkout`,
      );
      await expect(
        readFile(join(empty, ".gato/state.json"), "utf8"),
      ).rejects.toThrow();
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });

  it("niezgodna nazwa manifestu przerywa sync bez zapisu", async () => {
    await writeFile(
      join(kitDir, "gato/modules/demo.json"),
      JSON.stringify({ name: "inny", version: "0.3.0", description: "x" }),
    );
    await expect(stateSync(kitDir)).rejects.toThrow(
      'gato/modules/demo.json: name "inny" does not match the file name',
    );
    await expect(
      readFile(join(kitDir, ".gato/state.json"), "utf8"),
    ).rejects.toThrow();
  });
  it("zachowuje istniejacy wpis notes w projectModules", async () => {
    const notes = {
      manifest: {
        name: "notes",
        version: "0.1.0",
        description: "Notatki",
        requires: [],
        files: ["src/features/notes/**", "prisma/schema/notes.prisma"],
        dependencies: {},
        devDependencies: {},
        env: [{ name: "NOTES_LIMIT", example: "10" }],
        schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
        compose: null,
        selfhostCompose: null,
        ciSteps: null,
        workspaces: [],
        scripts: {},
        verify: null,
      },
    };
    await mkdir(join(kitDir, ".gato"), { recursive: true });
    await writeFile(
      join(kitDir, ".gato/state.json"),
      JSON.stringify({
        gatoVersion: "0.0.0",
        gatoFormat: 13,
        modules: {},
        projectModules: { notes },
      }),
    );
    await stateSync(kitDir);
    const state = await readState(kitDir);
    expect(state.projectModules).toEqual({ notes });
    expect(Object.keys(state.modules)).toEqual(["core", "demo", "needs-demo"]);
  });

  it("drugi stateSync z wpisem notes zwraca changed false", async () => {
    await mkdir(join(kitDir, ".gato"), { recursive: true });
    await writeFile(
      join(kitDir, ".gato/state.json"),
      JSON.stringify({
        gatoVersion: "0.0.0",
        gatoFormat: 13,
        modules: {},
        projectModules: {
          notes: {
            manifest: {
              name: "notes",
              version: "0.1.0",
              description: "Notatki",
              files: ["src/features/notes/**"],
            },
          },
        },
      }),
    );
    await stateSync(kitDir);
    expect(await stateSync(kitDir)).toEqual({ changed: false });
  });

  it("writes gatoFormat 13 of the gato config", async () => {
    await stateSync(kitDir);
    const raw = JSON.parse(
      await readFile(join(kitDir, ".gato/state.json"), "utf8"),
    );
    expect(raw.gatoFormat).toBe(13);
    expect((await readState(kitDir)).kitFormat).toBe(13);
  });

  it("moves a state without gatoFormat to the gatoFormat of the gato config and reports a change", async () => {
    await stateSync(kitDir);
    const statePath = join(kitDir, ".gato/state.json");
    const state = JSON.parse(await readFile(statePath, "utf8"));
    delete state.gatoFormat;
    await writeFile(statePath, JSON.stringify(state));
    expect(await stateSync(kitDir)).toEqual({ changed: true });
    expect(JSON.parse(await readFile(statePath, "utf8")).gatoFormat).toBe(13);
  });

  it("keeps an existing ejected map byte for byte", async () => {
    await mkdir(join(kitDir, ".gato"), { recursive: true });
    await writeFile(
      join(kitDir, ".gato/state.json"),
      JSON.stringify({
        gatoVersion: "0.0.0",
        gatoFormat: 13,
        modules: {},
        ejected: {
          "src/a.ts": { reason: "custom login", ejectedAt: "2026-11-23" },
        },
      }),
    );
    await stateSync(kitDir);
    const raw = await readFile(join(kitDir, ".gato/state.json"), "utf8");
    expect(
      raw.endsWith(
        '  "ejected": {\n    "src/a.ts": {\n      "reason": "custom login",\n      "ejectedAt": "2026-11-23"\n    }\n  }\n}\n',
      ),
    ).toBe(true);
    expect(await stateSync(kitDir)).toEqual({ changed: false });
  });
});
