import { describe, expect, it } from "vitest";
import * as migrate from "../index.js";
import { migrateCliDependency } from "../cli-dependency.js";
import { migrateGitignore } from "../gitignore.js";
import { findLegacyMentions } from "../leftovers.js";
import { migrateRegionMarkers } from "../regions.js";
import { resolveStateFiles } from "../resolve-state.js";
import { migratePackageScripts } from "../scripts.js";
import { migrateLegacyState } from "../state.js";

describe("migrate index", () => {
  it("re-exports every migration step and the state resolver", () => {
    expect(migrate.migrateLegacyState).toBe(migrateLegacyState);
    expect(migrate.migrateRegionMarkers).toBe(migrateRegionMarkers);
    expect(migrate.migratePackageScripts).toBe(migratePackageScripts);
    expect(migrate.migrateCliDependency).toBe(migrateCliDependency);
    expect(migrate.migrateGitignore).toBe(migrateGitignore);
    expect(migrate.resolveStateFiles).toBe(resolveStateFiles);
    expect(migrate.findLegacyMentions).toBe(findLegacyMentions);
  });
});
