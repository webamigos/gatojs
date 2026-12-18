import { describe, expect, it } from "vitest";
import { parseStateFile } from "../../manifest/state.js";
import { addManifestEntries, addProjectModule } from "../state-edit.js";
import { FIXTURE_STATE } from "./fixture-project.js";

function fixtureState() {
  return parseStateFile(JSON.stringify(FIXTURE_STATE));
}

describe("addProjectModule", () => {
  it("adds a manifest with version 0.1.0, no requires, the given files and no relations", () => {
    const next = addProjectModule(fixtureState(), {
      name: "time-off",
      description: "Time off",
      files: ["src/features/time-off/**", "src/app/[locale]/(app)/time-off/**"],
    });
    expect(next.projectModules["time-off"]).toEqual({
      manifest: {
        name: "time-off",
        version: "0.1.0",
        description: "Time off",
        requires: [],
        files: [
          "src/features/time-off/**",
          "src/app/[locale]/(app)/time-off/**",
        ],
        dependencies: {},
        devDependencies: {},
        env: [],
        schemaRelations: [],
        compose: null,
        selfhostCompose: null,
        ciSteps: null,
        workspaces: [],
        scripts: {},
        verify: null,
      },
    });
  });

  it("keeps the other project modules and does not change the state it was given", () => {
    const state = fixtureState();
    const next = addProjectModule(state, {
      name: "billing",
      description: "Billing",
      files: ["src/features/billing/**"],
    });
    expect(Object.keys(next.projectModules).sort()).toEqual([
      "billing",
      "notes",
    ]);
    expect(next.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
    ]);
    expect(Object.keys(state.projectModules)).toEqual(["notes"]);
    expect(Object.keys(next.modules).sort()).toEqual(["api-keys", "core"]);
  });
});

describe("addManifestEntries", () => {
  it("appends a missing file glob and a relation to a project module", () => {
    const next = addManifestEntries(fixtureState(), "notes", {
      files: ["prisma/schema/notes.prisma"],
      schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
    });
    expect(next.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
      "prisma/schema/notes.prisma",
    ]);
    expect(next.projectModules.notes?.manifest.schemaRelations).toEqual([
      { model: "Organization", field: "notes Note[]" },
    ]);
  });

  it("does not add a file glob or a relation twice", () => {
    const once = addManifestEntries(fixtureState(), "notes", {
      files: ["src/features/notes/**", "prisma/schema/notes.prisma"],
      schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
    });
    const twice = addManifestEntries(once, "notes", {
      files: ["prisma/schema/notes.prisma"],
      schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
    });
    expect(twice.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
      "prisma/schema/notes.prisma",
    ]);
    expect(twice.projectModules.notes?.manifest.schemaRelations).toEqual([
      { model: "Organization", field: "notes Note[]" },
    ]);
  });

  it("does not change the state it was given", () => {
    const state = fixtureState();
    addManifestEntries(state, "notes", {
      files: ["prisma/schema/notes.prisma"],
    });
    expect(state.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
    ]);
  });
});

describe("addManifestEntries edge cases", () => {
  it("refuses a feature that is not in projectModules", () => {
    expect(() =>
      addManifestEntries(fixtureState(), "ghost", { files: ["x/**"] }),
    ).toThrow("Feature ghost is not in projectModules");
  });

  it("leaves files unchanged when only relations are added", () => {
    const next = addManifestEntries(fixtureState(), "notes", {
      schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
    });
    expect(next.projectModules.notes?.manifest.files).toEqual([
      "src/features/notes/**",
    ]);
  });

  it("leaves relations empty when only files are added", () => {
    const next = addManifestEntries(fixtureState(), "notes", {
      files: ["prisma/schema/notes.prisma"],
    });
    expect(next.projectModules.notes?.manifest.schemaRelations).toEqual([]);
  });

  it("keeps the first relation when a second one is added", () => {
    const once = addManifestEntries(fixtureState(), "notes", {
      schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
    });
    const twice = addManifestEntries(once, "notes", {
      schemaRelations: [{ model: "Organization", field: "tags NoteTag[]" }],
    });
    expect(twice.projectModules.notes?.manifest.schemaRelations).toEqual([
      { model: "Organization", field: "notes Note[]" },
      { model: "Organization", field: "tags NoteTag[]" },
    ]);
  });

  it("treats the same field on another model as a different relation", () => {
    const once = addManifestEntries(fixtureState(), "notes", {
      schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
    });
    const twice = addManifestEntries(once, "notes", {
      schemaRelations: [{ model: "User", field: "notes Note[]" }],
    });
    expect(twice.projectModules.notes?.manifest.schemaRelations).toEqual([
      { model: "Organization", field: "notes Note[]" },
      { model: "User", field: "notes Note[]" },
    ]);
  });
});
