// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { moduleEvents } from "@/server-registry.generated";
import { coreEvents } from "@/shared/lib/events/core-events";
import { webhookSchemaSnapshot } from "@/shared/lib/events/webhook-schemas";
import { checkWebhookSchemaFiles } from "../../lib/webhook-schemas-files";
import {
  readReleaseBaseline,
  releaseBaselineProblems,
} from "../webhook-schemas-baseline";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const text = { type: "string" };
const deprecatedText = { type: "string", deprecated: true };

const object = (
  properties: Record<string, unknown>,
  required: readonly string[] = [],
) => ({ type: "object", properties, required });

const WITH_X = object({ x: text }, ["x"]);
const WITH_DEPRECATED_X = object({ x: deprecatedText }, ["x"]);
const WITHOUT_X = object({});

const NEEDS_MARKER =
  "webhook payload a.b x: property-removed since v0.130.0; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump";
const NEEDS_FORMAT =
  "webhook payload a.b x: property-removed since v0.130.0; a breaking change needs a gatoFormat bump";

describe("releaseBaselineProblems", () => {
  const problems = (
    baseline: Record<string, unknown> | null,
    current: Record<string, unknown>,
    baselineFormat = 22,
    currentFormat = 23,
  ) =>
    releaseBaselineProblems({
      tag: "v0.130.0",
      baseline,
      current,
      baselineFormat,
      currentFormat,
    });

  it("refuses a breaking change the release did not announce, even with a new format", () => {
    expect(problems({ "a.b": WITH_X }, { "a.b": WITHOUT_X })).toEqual([
      NEEDS_MARKER,
    ]);
  });

  it("asks for the marker first when the format did not move either", () => {
    expect(problems({ "a.b": WITH_X }, { "a.b": WITHOUT_X }, 23, 23)).toEqual([
      NEEDS_MARKER,
    ]);
  });

  it("accepts a breaking change that was released as deprecated, with a new format", () => {
    expect(
      problems({ "a.b": WITH_DEPRECATED_X }, { "a.b": WITHOUT_X }),
    ).toEqual([]);
  });

  it.each([
    ["the same", 22],
    ["a lower", 21],
  ])(
    "refuses a deprecated property removed under %s format",
    (_label, currentFormat) => {
      expect(
        problems(
          { "a.b": WITH_DEPRECATED_X },
          { "a.b": WITHOUT_X },
          22,
          currentFormat,
        ),
      ).toEqual([NEEDS_FORMAT]);
    },
  );

  it("does not accept a marker added together with the change", () => {
    expect(
      problems(
        { "a.b": WITH_X },
        { "a.b": object({ x: { type: "number", deprecated: true } }, ["x"]) },
      ),
    ).toEqual([
      "webhook payload a.b x: type-changed since v0.130.0; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump",
    ]);
  });

  it("does not take a marker that is not true for a deprecation", () => {
    expect(
      problems(
        { "a.b": object({ x: { type: "string", deprecated: false } }, ["x"]) },
        { "a.b": WITHOUT_X },
      ),
    ).toEqual([NEEDS_MARKER]);
  });

  it.each([
    ["another property", object({ x: text, y: deprecatedText })],
    ["the event", { ...WITH_X, deprecated: true }],
  ])("does not accept a marker on %s", (_label, released) => {
    expect(
      problems({ "a.b": released }, { "a.b": object({ y: deprecatedText }) }),
    ).toEqual([NEEDS_MARKER]);
  });

  it("does not accept a marker on the same property of another event", () => {
    expect(
      problems(
        { "a.b": WITH_X, "a.c": WITH_DEPRECATED_X },
        { "a.b": WITHOUT_X, "a.c": WITH_DEPRECATED_X },
      ),
    ).toEqual([NEEDS_MARKER]);
  });

  it.each([
    ["a nested object", (user: unknown) => object({ user }), "user.email"],
    [
      "a nullable object",
      (user: unknown) => object({ user: { anyOf: [user, { type: "null" }] } }),
      "user.email",
    ],
    [
      "array items",
      (user: unknown) => object({ users: { type: "array", items: user } }),
      "users[].email",
    ],
  ])("finds the marker inside %s", (_label, wrap, changedPath) => {
    const without = { "a.b": wrap(object({})) };
    expect(
      problems({ "a.b": wrap(object({ email: deprecatedText })) }, without),
    ).toEqual([]);
    expect(problems({ "a.b": wrap(object({ email: text })) }, without)).toEqual(
      [
        `webhook payload a.b ${changedPath}: property-removed since v0.130.0; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump`,
      ],
    );
  });

  describe("a property removed from both variants of a union", () => {
    const union = (first: unknown, second: unknown) => ({
      "a.b": object({
        u: {
          anyOf: [
            object({ k: text, x: first }),
            object({ k: text, x: second }),
          ],
        },
      }),
    });
    const without = { "a.b": object({ u: object({ k: text }) }) };

    it("is refused once when only the last variant was deprecated", () => {
      expect(problems(union(text, deprecatedText), without)).toEqual([
        "webhook payload a.b u.x: property-removed since v0.130.0; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump",
      ]);
    });

    it("is accepted when both variants were deprecated", () => {
      expect(problems(union(deprecatedText, deprecatedText), without)).toEqual(
        [],
      );
    });
  });

  it("accepts the removal of an event released as deprecated, with a new format", () => {
    expect(problems({ "a.b": { ...WITH_X, deprecated: true } }, {})).toEqual(
      [],
    );
  });

  it("refuses the removal of a deprecated event under the same format", () => {
    expect(
      problems({ "a.b": { ...WITH_X, deprecated: true } }, {}, 23, 23),
    ).toEqual([
      "webhook payload a.b: event-removed since v0.130.0; a breaking change needs a gatoFormat bump",
    ]);
  });

  it("refuses the removal of an event of which only a property was deprecated", () => {
    expect(problems({ "a.b": WITH_DEPRECATED_X }, {})).toEqual([
      "webhook payload a.b: event-removed since v0.130.0; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump",
    ]);
  });

  it("refuses a new required property, which no release can announce", () => {
    expect(problems({ "a.b": WITHOUT_X }, { "a.b": WITH_X })).toEqual([
      "webhook payload a.b x: new-required since v0.130.0; mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump",
    ]);
  });

  it("accepts additive changes under the same format", () => {
    expect(
      problems(
        { "a.b": WITH_X },
        { "a.b": object({ x: text, y: text }, ["x"]), "a.c": WITH_X },
        23,
        23,
      ),
    ).toEqual([]);
  });

  it("has nothing to compare when the release had no snapshot", () => {
    expect(problems(null, { "a.b": WITH_X }, 23, 23)).toEqual([]);
  });
});

const directories: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function git(dir: string, ...args: string[]): void {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  execFileSync("git", args, {
    cwd: dir,
    stdio: "pipe",
    env: {
      ...inherited,
      NODE_ENV: "test",
      GIT_AUTHOR_NAME: "Tester",
      GIT_AUTHOR_EMAIL: "tester@example.com",
      GIT_COMMITTER_NAME: "Tester",
      GIT_COMMITTER_EMAIL: "tester@example.com",
      GIT_CONFIG_GLOBAL: "/dev/null",
    },
  });
}

function commit(dir: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "change");
}

function createRepository(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "webhook-baseline-"));
  directories.push(dir);
  git(dir, "init", "-q", "-b", "main");
  commit(dir, files);
  return dir;
}

const SNAPSHOT = "webhook-schemas.gato.json";
const FORMAT = "gato/gato.json";
const NO_TAG =
  'no release tag matching "v[0-9]*" is reachable from HEAD, so the released webhook payloads cannot be read; fetch the full history with tags (git fetch --unshallow --tags, or fetch-depth: 0 in actions/checkout)';

describe("readReleaseBaseline", () => {
  it("reads the snapshot and the format as the release had them, not the working copy", () => {
    const dir = createRepository({
      [SNAPSHOT]: JSON.stringify({ "a.b": WITH_X }),
      [FORMAT]: '{ "gatoFormat": 22 }',
    });
    git(dir, "tag", "v0.130.0");
    commit(dir, { [SNAPSHOT]: "{}", [FORMAT]: '{ "gatoFormat": 23 }' });

    expect(readReleaseBaseline({ repoDir: dir, env: { CI: "true" } })).toEqual({
      tag: "v0.130.0",
      baseline: { "a.b": WITH_X },
      baselineFormat: 22,
    });
  });

  it("takes the last release reachable from HEAD, past other tags", () => {
    const dir = createRepository({
      [SNAPSHOT]: "{}",
      [FORMAT]: '{ "gatoFormat": 1 }',
    });
    git(dir, "tag", "v0.9.0");
    git(dir, "checkout", "-q", "-b", "other");
    commit(dir, { [FORMAT]: '{ "gatoFormat": 9 }' });
    git(dir, "tag", "v0.99.0");
    git(dir, "checkout", "-q", "main");
    commit(dir, { [FORMAT]: '{ "gatoFormat": 2 }' });
    git(dir, "tag", "v0.10.0");
    commit(dir, { [FORMAT]: '{ "gatoFormat": 3 }' });
    git(dir, "tag", "vnext");
    git(dir, "tag", "gato-cli-1.0.0");

    expect(readReleaseBaseline({ repoDir: dir, env: {} })).toEqual({
      tag: "v0.10.0",
      baseline: {},
      baselineFormat: 2,
    });
  });

  it("reads the given repository when a git hook points GIT_DIR at another one", () => {
    const dir = createRepository({
      [SNAPSHOT]: "{}",
      [FORMAT]: '{ "gatoFormat": 22 }',
    });
    git(dir, "tag", "v0.130.0");
    const other = createRepository({
      [SNAPSHOT]: "{}",
      [FORMAT]: '{ "gatoFormat": 9 }',
    });
    git(other, "tag", "v9.9.9");
    vi.stubEnv("GIT_DIR", path.join(other, ".git"));

    expect(readReleaseBaseline({ repoDir: dir, env: {} })).toEqual({
      tag: "v0.130.0",
      baseline: {},
      baselineFormat: 22,
    });
  });

  it("has no baseline when the release did not have the file yet", () => {
    const dir = createRepository({ [FORMAT]: '{ "gatoFormat": 22 }' });
    git(dir, "tag", "v0.130.0");
    commit(dir, { [SNAPSHOT]: "{}" });

    expect(readReleaseBaseline({ repoDir: dir, env: { CI: "true" } })).toEqual({
      tag: "v0.130.0",
      baseline: null,
      baselineFormat: 22,
    });
  });

  it("does not take an unreadable snapshot for a missing one", () => {
    const dir = createRepository({
      [SNAPSHOT]: "{",
      [FORMAT]: '{ "gatoFormat": 22 }',
    });
    git(dir, "tag", "v0.130.0");

    expect(() => readReleaseBaseline({ repoDir: dir, env: {} })).toThrow();
  });

  it("does not take a missing format for an old one", () => {
    const dir = createRepository({ [SNAPSHOT]: "{}", [FORMAT]: "{}" });
    git(dir, "tag", "v0.130.0");

    expect(() => readReleaseBaseline({ repoDir: dir, env: {} })).toThrow(
      "gatoFormat",
    );
  });

  describe("without a reachable release tag", () => {
    const untagged = () => {
      const dir = createRepository({ [SNAPSHOT]: "{}" });
      git(dir, "tag", "vnext");
      return dir;
    };

    const taggedOnAnotherBranch = () => {
      const dir = createRepository({ [SNAPSHOT]: "{}" });
      git(dir, "checkout", "-q", "-b", "other");
      commit(dir, { [FORMAT]: '{ "gatoFormat": 9 }' });
      git(dir, "tag", "v0.99.0");
      git(dir, "checkout", "-q", "main");
      return dir;
    };

    it.each([
      ["there is none", untagged],
      ["the only one is on another branch", taggedOnAnotherBranch],
    ])("fails in CI and says how to get the tags when %s", (_label, create) => {
      const repoDir = create();
      expect(() =>
        readReleaseBaseline({ repoDir, env: { CI: "true" } }),
      ).toThrow(NO_TAG);
    });

    it.each([
      ["there is none", untagged],
      ["the only one is on another branch", taggedOnAnotherBranch],
    ])(
      "gives the reason to skip on a developer's machine when %s",
      (_label, create) => {
        expect(readReleaseBaseline({ repoDir: create(), env: {} })).toEqual({
          skipReason: NO_TAG,
        });
      },
    );
  });
});

describe("a branch that removes a property and rewrites the snapshot to match", () => {
  it("passes the contract check and fails against the release", async () => {
    const dir = createRepository({
      [SNAPSHOT]: JSON.stringify({ "a.b": WITH_X }),
      "webhook-schemas.project.json": "{}\n",
      [FORMAT]: '{ "gatoFormat": 22 }',
      ".gato/state.json": '{ "modules": {}, "projectModules": {} }',
      "src/features/a/module.ts": "export default {};\n",
    });
    git(dir, "tag", "v0.130.0");
    const current = { "a.b": WITHOUT_X };

    expect(
      await checkWebhookSchemaFiles({ root: dir, current, env: {} }),
    ).toEqual(["webhook payload a.b x: property-removed"]);

    commit(dir, {
      [SNAPSHOT]: JSON.stringify(current),
      [FORMAT]: '{ "gatoFormat": 23 }',
    });

    expect(
      await checkWebhookSchemaFiles({ root: dir, current, env: {} }),
    ).toEqual([]);
    const release = readReleaseBaseline({ repoDir: dir, env: { CI: "true" } });
    if ("skipReason" in release) {
      throw new Error(release.skipReason);
    }
    expect(
      releaseBaselineProblems({ ...release, current, currentFormat: 23 }),
    ).toEqual([NEEDS_MARKER]);
  });
});

describe("the webhook payloads of this repository", () => {
  it("have no unannounced breaking change since the last release", async (context) => {
    const release = readReleaseBaseline({
      repoDir: repoRoot,
      env: process.env,
    });
    if ("skipReason" in release) {
      return context.skip(release.skipReason);
    }
    const { default: gato } = await import("../../../gato/gato.json");
    expect(
      releaseBaselineProblems({
        ...release,
        current: webhookSchemaSnapshot({
          catalog: extensionPoints,
          core: coreEvents,
          events: moduleEvents,
        }),
        currentFormat: gato.gatoFormat,
      }),
    ).toEqual([]);
  });
});
