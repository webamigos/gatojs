import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withProjectModulesDisabled } from "../project-modules";

let directory: string;

function writeState(state: unknown) {
  writeFileSync(
    path.join(directory, ".gato/state.json"),
    JSON.stringify(state),
  );
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "gato-project-modules-"));
  mkdirSync(path.join(directory, ".gato"));
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe("withProjectModulesDisabled", () => {
  it("disables every project module and no GatoJS module", () => {
    writeState({
      modules: { jobs: {} },
      projectModules: { invoices: {}, reports: {} },
    });

    expect(withProjectModulesDisabled({ default: {} }, directory)).toEqual({
      default: {
        modules: {
          invoices: { enabled: false },
          reports: { enabled: false },
        },
      },
    });
  });

  it("keeps the rest of the project's config, also of a module it disables", () => {
    writeState({ projectModules: { reports: {} } });

    expect(
      withProjectModulesDisabled(
        {
          default: {
            timezone: "Europe/Warsaw",
            modules: {
              jobs: { enabled: false },
              reports: { enabled: true, access: { adminOnly: true } },
            },
          },
        },
        directory,
      ),
    ).toEqual({
      default: {
        timezone: "Europe/Warsaw",
        modules: {
          jobs: { enabled: false },
          reports: { enabled: false, access: { adminOnly: true } },
        },
      },
    });
  });

  it("changes no module when the project has none of its own", () => {
    writeState({ modules: { jobs: {} } });

    expect(
      withProjectModulesDisabled(
        { default: { modules: { jobs: { enabled: true } } } },
        directory,
      ),
    ).toEqual({ default: { modules: { jobs: { enabled: true } } } });
  });
});
