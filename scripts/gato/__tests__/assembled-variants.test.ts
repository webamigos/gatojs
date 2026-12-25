// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  parseVariants,
  projectEnvironment,
  verifyCommands,
  verifyVariants,
} from "../lib/assembled-variants";

type Variant = { name: string; modules: string[] };
type Outcome =
  { ok: true } | { ok: false; step: string; log: string; directory: string };

const variant = (name: string): Variant => ({ name, modules: [name] });

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

function recorder(outcomes: Record<string, Outcome | Error>) {
  const lines: string[] = [];
  const finished: string[] = [];
  const load = { active: 0, highest: 0 };
  return {
    finished,
    load,
    output: () => lines.join("\n"),
    log: (line: string) => {
      lines.push(line);
    },
    run: async ({ name }: Variant): Promise<Outcome> => {
      load.active += 1;
      load.highest = Math.max(load.highest, load.active);
      await nextTurn();
      load.active -= 1;
      finished.push(name);
      const outcome = outcomes[name] ?? { ok: true };
      if (outcome instanceof Error) {
        throw outcome;
      }
      return outcome;
    },
  };
}

describe("parseVariants", () => {
  it("checks core and jobs when no variant is given", () => {
    expect(parseVariants([])).toEqual([
      { name: "core", modules: [] },
      { name: "jobs", modules: ["jobs"] },
    ]);
  });

  it("reads core as a project without modules", () => {
    expect(parseVariants(["core"])).toEqual([{ name: "core", modules: [] }]);
  });

  it("reads modules joined with + as one project", () => {
    expect(parseVariants(["jobs+audit-logs"])).toEqual([
      { name: "jobs+audit-logs", modules: ["jobs", "audit-logs"] },
    ]);
  });

  it("keeps one variant when it is repeated", () => {
    expect(parseVariants(["core", "core"])).toEqual([
      { name: "core", modules: [] },
    ]);
  });

  it("drops a repeated variant that is not next to the first one", () => {
    expect(parseVariants(["core", "jobs", "core"])).toEqual([
      { name: "core", modules: [] },
      { name: "jobs", modules: ["jobs"] },
    ]);
  });

  it.each([
    ["", '""'],
    ["jobs+", '"jobs+"'],
    ["+jobs", '"+jobs"'],
    ["core+jobs", '"core+jobs"'],
    ["jobs+core", '"jobs+core"'],
    ["jobs+jobs", '"jobs+jobs"'],
    ["../x", '"../x"'],
    ["--all", '"--all"'],
    ["jobs/x", '"jobs/x"'],
    ["1jobs", '"1jobs"'],
    ["Jobs", '"Jobs"'],
    ["jobs+../x", '"jobs+../x"'],
  ])("refuses the argument %j and quotes it", (argument, quoted) => {
    expect(() => parseVariants([argument])).toThrow(quoted);
  });

  it("refuses a bad argument that follows a good one", () => {
    expect(() => parseVariants(["core", "../x"])).toThrow('"../x"');
  });

  test.prop([
    fc.uniqueArray(
      fc
        .stringMatching(/^[a-z][a-z0-9-]*$/)
        .filter((moduleName) => moduleName !== "core"),
      { minLength: 1, maxLength: 5 },
    ),
  ])("keeps every valid module name and its order", (modules) => {
    expect(parseVariants([modules.join("+")])).toEqual([
      { name: modules.join("+"), modules },
    ]);
  });
});

describe("verifyCommands", () => {
  it("splits the script at && into argument lists", () => {
    expect(verifyCommands("npm run lint && npm test")).toEqual([
      ["npm", "run", "lint"],
      ["npm", "test"],
    ]);
  });

  it("reads a script with one command", () => {
    expect(verifyCommands("turbo run test typecheck lint")).toEqual([
      ["turbo", "run", "test", "typecheck", "lint"],
    ]);
  });

  it("ignores extra spaces between words", () => {
    expect(verifyCommands("npm  run   lint&&npm test")).toEqual([
      ["npm", "run", "lint"],
      ["npm", "test"],
    ]);
  });

  it("keeps the flags and the -- separator", () => {
    expect(
      verifyCommands(
        "npm run --if-present verify:modules && npm run gato -- doctor --files",
      ),
    ).toEqual([
      ["npm", "run", "--if-present", "verify:modules"],
      ["npm", "run", "gato", "--", "doctor", "--files"],
    ]);
  });

  it.each([
    ["npm test | tee x", '"npm test | tee x"'],
    ["npm test; rm x", '"npm test; rm x"'],
    ["A=$B npm test", '"A=$B npm test"'],
    ["CI=1 npm test", '"CI=1 npm test"'],
    ["npm run lint && CI=1 npm test", '"CI=1 npm test"'],
    ["npm test || true", '"npm test || true"'],
    ['echo "x"', '"echo "x""'],
    ["npm test && ", '""'],
    ["", '""'],
    [" && npm test", '""'],
    ["npm run lint && npm test | tee x", '"npm test | tee x"'],
    ["npm test; rm x && npm run lint", '"npm test; rm x"'],
  ])("refuses %j and quotes the part it cannot run", (script, quoted) => {
    expect(() => verifyCommands(script)).toThrow(quoted);
  });

  it("accepts = in a later word", () => {
    expect(verifyCommands("turbo run test --concurrency=1")).toEqual([
      ["turbo", "run", "test", "--concurrency=1"],
    ]);
  });

  it("can read the verify script of this repository", () => {
    const { scripts } = JSON.parse(
      fs.readFileSync(
        path.resolve(import.meta.dirname, "../../../package.json"),
        "utf8",
      ),
    ) as { scripts: { verify: string } };
    expect(() => verifyCommands(scripts.verify)).not.toThrow();
  });
});

describe("projectEnvironment", () => {
  const environment = (variables: Record<string, string>) =>
    variables as unknown as NodeJS.ProcessEnv;

  it("keeps what the project needs and nothing that points at this repository", () => {
    expect(
      projectEnvironment(
        environment({
          HOME: "/home/dev",
          PATH: "/first/bin:/repo/node_modules/.bin:/other/node_modules/.bin:/repo/node_modules/.bin-extra:/last/bin",
          NODE_ENV: "production",
          npm_config_prefix: "/repo",
          npm_lifecycle_event: "npx",
          GIT_DIR: "/repo/.git",
          GIT_INDEX_FILE: "/repo/.git/index",
        }),
        "/repo/node_modules/.bin",
      ),
    ).toEqual({
      HOME: "/home/dev",
      PATH: "/first/bin:/other/node_modules/.bin:/repo/node_modules/.bin-extra:/last/bin",
      CI: "true",
      TARGET_ENV: "ci",
      GATO_ALL_TESTS: "true",
      VITEST_MAX_WORKERS: "3",
      TURBO_CONCURRENCY: "1",
    });
  });

  it("has no dropped name left as a key", () => {
    const names = Object.keys(
      projectEnvironment(
        environment({
          PATH: "/bin",
          NODE_ENV: "test",
          npm_command: "exec",
          GIT_WORK_TREE: "/repo",
        }),
        "/repo/node_modules/.bin",
      ),
    );
    expect(names).not.toContain("NODE_ENV");
    expect(names).not.toContain("npm_command");
    expect(names).not.toContain("GIT_WORK_TREE");
  });

  it("keeps names that only contain a dropped prefix", () => {
    expect(
      projectEnvironment(
        environment({ PATH: "/bin", MY_GIT_USER: "a", my_npm_cache: "b" }),
        "/repo/node_modules/.bin",
      ),
    ).toMatchObject({ MY_GIT_USER: "a", my_npm_cache: "b" });
  });

  it("replaces values the caller has set", () => {
    expect(
      projectEnvironment(
        environment({
          PATH: "/bin",
          CI: "false",
          TARGET_ENV: "production",
          GATO_ALL_TESTS: "false",
          VITEST_MAX_WORKERS: "16",
          TURBO_CONCURRENCY: "10",
        }),
        "/repo/node_modules/.bin",
      ),
    ).toEqual({
      PATH: "/bin",
      CI: "true",
      TARGET_ENV: "ci",
      GATO_ALL_TESTS: "true",
      VITEST_MAX_WORKERS: "3",
      TURBO_CONCURRENCY: "1",
    });
  });

  it("does not change its argument", () => {
    const variables = environment({
      PATH: "/bin:/repo/node_modules/.bin",
      NODE_ENV: "test",
      npm_command: "exec",
      GIT_DIR: "/repo/.git",
    });
    projectEnvironment(variables, "/repo/node_modules/.bin");
    expect(variables).toEqual({
      PATH: "/bin:/repo/node_modules/.bin",
      NODE_ENV: "test",
      npm_command: "exec",
      GIT_DIR: "/repo/.git",
    });
  });
});

describe("verifyVariants", () => {
  it("gives exit code 0 when every variant passes", async () => {
    const { run, log, finished } = recorder({});
    expect(
      await verifyVariants([variant("alpha"), variant("beta")], { run, log }),
    ).toBe(0);
    expect(finished.toSorted()).toEqual(["alpha", "beta"]);
  });

  it.each(["alpha", "beta", "gamma", "delta"])(
    "gives exit code 1 and finishes the others when only %s fails",
    async (failing) => {
      const { run, log, finished } = recorder({
        [failing]: {
          ok: false,
          step: "typecheck",
          log: "/tmp/failed.log",
          directory: "/tmp/failed-app",
        },
      });
      const code = await verifyVariants(
        [variant("alpha"), variant("beta"), variant("gamma"), variant("delta")],
        { run, log },
      );
      expect(code).toBe(1);
      expect(finished.toSorted()).toEqual(["alpha", "beta", "delta", "gamma"]);
    },
  );

  it("names every failed variant with its step, log file and project directory", async () => {
    const { run, log, output } = recorder({
      alpha: {
        ok: false,
        step: "typecheck",
        log: "/tmp/logs/first.log",
        directory: "/tmp/projects/one",
      },
      gamma: {
        ok: false,
        step: "build",
        log: "/tmp/logs/third.log",
        directory: "/tmp/projects/three",
      },
    });
    await verifyVariants(
      [variant("alpha"), variant("beta"), variant("gamma")],
      { run, log },
    );
    for (const text of [
      "alpha",
      "typecheck",
      "/tmp/logs/first.log",
      "/tmp/projects/one",
      "gamma",
      "build",
      "/tmp/logs/third.log",
      "/tmp/projects/three",
    ]) {
      expect(output()).toContain(text);
    }
  });

  it.each(["alpha", "beta", "gamma"])(
    "gives exit code 1, names %s and finishes the others when its run rejects",
    async (failing) => {
      const { run, log, output, finished } = recorder({
        [failing]: new Error("no space left on device"),
      });
      const code = await verifyVariants(
        [variant("alpha"), variant("beta"), variant("gamma")],
        { run, log },
      );
      expect(code).toBe(1);
      expect(output()).toContain(failing);
      expect(output()).toContain("no space left on device");
      expect(finished.toSorted()).toEqual(["alpha", "beta", "gamma"]);
    },
  );

  it("never runs more than two variants at once", async () => {
    const { run, log, finished, load } = recorder({});
    await verifyVariants(
      [
        variant("alpha"),
        variant("beta"),
        variant("gamma"),
        variant("delta"),
        variant("epsilon"),
      ],
      { run, log },
    );
    expect(load.highest).toBeLessThanOrEqual(2);
    expect(finished).toHaveLength(5);
  });
});
