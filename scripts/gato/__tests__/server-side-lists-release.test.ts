// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assemblableFiles,
  matchFiles,
} from "../../../packages/gato-cli/src/source/files";
import { readSourceConfig } from "../../../packages/gato-cli/src/source/config";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const NEW_SHARED_FILES = [
  "src/components/ui/use-pagination-focus.ts",
  "src/shared/components/list/account-list-toolbar.tsx",
  "src/shared/components/list/list-columns.tsx",
  "src/shared/components/list/list-pagination.tsx",
  "src/shared/components/list/list-region.tsx",
  "src/shared/components/list/person-cells.tsx",
  "src/shared/components/list/search-field.tsx",
  "src/shared/hooks/use-list-sorting.ts",
  "src/shared/hooks/use-list-url-params.ts",
  "src/shared/hooks/use-row-focus.ts",
  "src/shared/lib/auth/account-status-where.ts",
  "src/shared/lib/list/account-search-where.ts",
  "src/shared/lib/list/list-params.ts",
  "src/shared/lib/list/load-page.ts",
  "src/shared/lib/list/search-limit.ts",
  "src/shared/lib/list/search-text.ts",
];

const NEW_USERS_FILES = ["src/features/users/components/users-table.tsx"];

const TEXT_FILE = /\.(ts|tsx|js|mjs|cjs|json|md)$/;
const TEST_FILE = /(^|\/)__tests__\/|\.(test|spec)\.tsx?$/;

const read = (file: string): string =>
  fs.readFileSync(path.join(repoRoot, file), "utf8");

type RecordedModule = {
  version: string;
  manifest: { version: string; requiresCore?: string };
};

const manifest = (name: string): { version: string; requiresCore?: string } =>
  JSON.parse(read(`gato/modules/${name}.json`)) as {
    version: string;
    requiresCore?: string;
  };

const recorded = (name: string): RecordedModule =>
  (
    JSON.parse(read(".gato/state.json")) as {
      modules: Record<string, RecordedModule>;
    }
  ).modules[name];

describe("the versions of the server-side lists release", () => {
  it.each([
    ["core", "0.118.0"],
    ["audit-logs", "0.18.0"],
  ])("has %s at %s in the manifest and in the state", (name, version) => {
    expect(manifest(name).version).toBe(version);
    expect(recorded(name).version).toBe(version);
    expect(recorded(name).manifest.version).toBe(version);
  });

  it("has audit-logs requiring core 0.118.0 or newer in the manifest and in the state", () => {
    expect(manifest("audit-logs").requiresCore).toBe(">=0.118.0");
    expect(recorded("audit-logs").manifest.requiresCore).toBe(">=0.118.0");
  });
});

describe("the server-side lists release", () => {
  let shippedFiles: string[];
  let coreFiles: string[];

  beforeAll(async () => {
    const config = await readSourceConfig(repoRoot);
    shippedFiles = (await assemblableFiles(repoRoot, config)).filter((file) =>
      fs.existsSync(path.join(repoRoot, file)),
    );
    const core = JSON.parse(read("gato/modules/core.json")) as {
      files: string[];
    };
    coreFiles = matchFiles(core.files, shippedFiles);
  });

  it.each([...NEW_SHARED_FILES, ...NEW_USERS_FILES])(
    "ships %s with core",
    (file) => {
      expect(coreFiles).toContain(file);
    },
  );

  it.each(["getUserAccountsQuery", "getOrganizationMembersQuery"])(
    "names the removed %s nowhere in shipped code",
    (name) => {
      const code = shippedFiles.filter(
        (file) => TEXT_FILE.test(file) && !TEST_FILE.test(file),
      );

      expect(code).toContain(
        "src/features/users/services/queries/user-account-queries.ts",
      );
      expect(code).toContain(
        "src/features/organizations/services/queries/organization-queries.ts",
      );
      expect(code.filter((file) => read(file).includes(name))).toEqual([]);
    },
  );
});
