import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";

const PAGE = "export default function Page() {\n  return null;\n}\n";

const moduleWithPrefixes = (key: string, prefixes: string): string =>
  `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "${key}",
  nav: [],
  routePrefixes: ${prefixes},
  commands: [],
});
`;

let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(() => {
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function makeProject(routePages: string[] = []): Promise<string> {
  const dir = await makeTempDir("gato-routes-");
  const state = {
    ...FIXTURE_STATE,
    modules: {
      ...FIXTURE_STATE.modules,
      "api-keys": {
        ...FIXTURE_STATE.modules["api-keys"],
        manifest: {
          ...FIXTURE_STATE.modules["api-keys"].manifest,
          files: ["src/features/api-keys/**"],
        },
      },
    },
    projectModules: {
      billing: {
        manifest: {
          name: "billing",
          version: "0.1.0",
          description: "Billing",
          files: ["src/features/billing/**"],
        },
      },
    },
  };
  await writeProjectFile(
    dir,
    ".gato/state.json",
    `${JSON.stringify(state, null, 2)}\n`,
  );
  await writeProjectFile(
    dir,
    "src/features/billing/module.ts",
    moduleWithPrefixes("billing", '["/reports"]'),
  );
  await writeProjectFile(
    dir,
    "src/features/api-keys/module.ts",
    moduleWithPrefixes("api-keys", '["/api-keys", "/developer"]'),
  );
  for (const page of routePages) {
    await writeProjectFile(dir, page, PAGE);
  }
  return dir;
}

async function expectRefusal(dir: string, name: string, problem: string) {
  const before = await snapshotDir(dir, []);
  const outcome = await runNew({
    argv: ["feature", name],
    projectDir: dir,
    distribution: "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
  expect(outcome.exitCode).toBe(1);
  expect(outcome.stderr).toBe(`Nothing was written:\n- ${problem}\n`);
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new feature: a name that is already a route", () => {
  it("refuses admin when src/app/[locale]/(app)/admin exists", async () => {
    const dir = await makeProject(["src/app/[locale]/(app)/admin/page.tsx"]);
    await expectRefusal(
      dir,
      "admin",
      "Route /admin already exists: src/app/[locale]/(app)/admin",
    );
  });

  it("refuses sign-in when src/app/[locale]/(auth)/sign-in exists", async () => {
    const dir = await makeProject(["src/app/[locale]/(auth)/sign-in/page.tsx"]);
    await expectRefusal(
      dir,
      "sign-in",
      "Route /sign-in already exists: src/app/[locale]/(auth)/sign-in",
    );
  });

  it("refuses accept-invitation when the segment sits directly under src/app/[locale]", async () => {
    const dir = await makeProject([
      "src/app/[locale]/accept-invitation/page.tsx",
    ]);
    await expectRefusal(
      dir,
      "accept-invitation",
      "Route /accept-invitation already exists: src/app/[locale]/accept-invitation",
    );
  });

  it("refuses a name that is a route prefix of another project module", async () => {
    const dir = await makeProject();
    await expectRefusal(
      dir,
      "reports",
      "Route /reports is already used by module billing",
    );
  });

  it("refuses a name that is a route prefix of an installed GatoJS module", async () => {
    const dir = await makeProject();
    await expectRefusal(
      dir,
      "developer",
      "Route /developer is already used by module api-keys",
    );
  });

  it("reports the route refusal as JSON with --json and writes nothing", async () => {
    const dir = await makeProject(["src/app/[locale]/(app)/admin/page.tsx"]);
    const before = await snapshotDir(dir, []);
    const outcome = await runNew({
      argv: ["feature", "admin", "--json"],
      projectDir: dir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: false,
      problems: ["Route /admin already exists: src/app/[locale]/(app)/admin"],
    });
    expect(await snapshotDir(dir, [])).toEqual(before);
  });

  it("still accepts a name no route or prefix uses", async () => {
    const dir = await makeProject(["src/app/[locale]/(app)/admin/page.tsx"]);
    const outcome = await runNew({
      argv: ["feature", "notes"],
      projectDir: dir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.exitCode).toBe(0);
  });
});
