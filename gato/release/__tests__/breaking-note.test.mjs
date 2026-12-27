import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptPath = fileURLToPath(
  new URL("../breaking-note.mjs", import.meta.url),
);

const PROBLEM =
  'This pull request is a breaking change: add an entry with "release": "next" to gato/breaking-changes.json';

const released = {
  release: "0.148.0",
  module: "storage",
  change: "A changed.",
  action: "Do B.",
};
const waiting = {
  release: "next",
  module: "core",
  change: "C changed.",
  action: "Do D.",
};
const added = {
  release: "next",
  module: "uploads",
  change: "E changed.",
  action: "Do F.",
};

describe("isBreaking", () => {
  const load = async () =>
    (await import(pathToFileURL(scriptPath).href)).isBreaking;

  for (const [title, body] of [
    ["feat(storage)!: x", ""],
    ["feat!: x", ""],
    ["Fix(core)!: x", ""],
    ["feat(users): x", "Text\n\nBREAKING CHANGE: y"],
    ["feat(users): x", "Text\r\n\r\nBREAKING CHANGE: y\r\nMore text"],
    ["feat(users): x", "BREAKING-CHANGE: y"],
    ["feat(users): x", "Text\n\n* breaking-change: y"],
    ["feat(users): x", "Text\n  | Breaking Change: y"],
    ["feat(users): x", "Breaking change in the API"],
    ["feat(users): x", "BREAKING CHANGE: y\r\n"],
    ["!: x", ""],
    ["(x)!: y", ""],
  ]) {
    it(`is true for the title ${JSON.stringify(title)} with the text ${JSON.stringify(body)}`, async () => {
      assert.equal((await load())({ title, body }), true);
    });
  }

  for (const [title, body] of [
    ["feat(users): x", ""],
    ["feat: wow!", ""],
    ["feat: use a!: b", ""],
    ["feat!:x", ""],
    ["feat(users): x", "the `BREAKING CHANGE:` footer goes here"],
    ["feat(users): x", "Text\n\nNot a BREAKING CHANGE: y"],
    ["feat(users): x", "Breaking changes are listed in one file."],
    ["feat(users): x", "Follow-up of\nfeat(storage)!: y"],
    ["feat(users): x", "Breaking change"],
    ["feat(users): x", "Breaking change\n"],
    ["feat(users): x", "Breaking change\r\n"],
    ["feat(users): x", "Text\r\n\r\nBreaking change\r\nMore text"],
    ["feat-x!: y", ""],
  ]) {
    it(`is false for the title ${JSON.stringify(title)} with the text ${JSON.stringify(body)}`, async () => {
      assert.equal((await load())({ title, body }), false);
    });
  }
});

describe("isBreaking for a text that GitHub wraps at 72 characters", () => {
  const load = async () =>
    (await import(pathToFileURL(scriptPath).href)).isBreaking;
  const title = "feat(users): x";

  for (const [name, body] of [
    [
      "the words start the second wrapped line",
      "The registry now reads every manifest once at start, which makes it a breaking change for projects that patch it.",
    ],
    [
      "the words start the third wrapped line",
      "The registry now reads every manifest once at the start of the application and keeps the result in memory until the process ends, a breaking change for projects that patch it.",
    ],
    [
      "the long sentence stands between other lines that end with \\r\\n",
      "Text\r\n\r\nThe registry now reads every manifest once at start, which makes it a breaking change for projects that patch it.\r\n\r\nMore text\r\n",
    ],
    [
      "the first of the two words would end at character 73",
      "The registry now reads every manifest thrice at the start; it is breaking change for projects that patch it.",
    ],
    [
      "the words follow an address longer than a line",
      "https://github.com/webamigos/gatojs/blob/main/docs/adrs/a-very-long-file-name.md breaking change for projects.",
    ],
  ]) {
    it(`is true when ${name}`, async () => {
      assert.equal((await load())({ title, body }), true);
    });
  }

  for (const [name, body] of [
    [
      "a short sentence has the words in the middle",
      "This is a breaking change for projects that patch it.",
    ],
    [
      "the words stay in the middle of a wrapped line",
      "The registry now reads every manifest once at the start of the application and keeps the result in memory until the process ends, so this is a breaking change for projects that patch it.",
    ],
    [
      "the first of the two words ends at character 72",
      "The registry now reads every manifest twice at the start; it is breaking change for projects that patch it.",
    ],
    [
      "only two short lines together pass 72 characters",
      "The registry reads every manifest once at start.\nThat is no longer a breaking change for anyone.",
    ],
  ]) {
    it(`is false when ${name}`, async () => {
      assert.equal((await load())({ title, body }), false);
    });
  }
});

describe("breaking-note.mjs in a repository", () => {
  let dir;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "breaking-note-"));
    git("init", "-q");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    git("config", "commit.gpgsign", "false");
    mkdirSync(join(dir, "gato"));
    writeFileSync(join(dir, "gato", "gato.json"), '{ "version": "0.149.0" }\n');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function git(...args) {
    return execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
    }).trim();
  }

  function writeEntries(entries) {
    writeFileSync(
      join(dir, "gato", "breaking-changes.json"),
      `${JSON.stringify(entries, null, 2)}\n`,
    );
  }

  function commit() {
    git("add", "-A");
    git("commit", "-q", "--no-verify", "--allow-empty", "-m", "commit");
    return git("rev-parse", "HEAD");
  }

  function pullRequest({ base, head }) {
    if (base) {
      writeEntries(base);
    }
    const sha = commit();
    if (head) {
      writeEntries(head);
    }
    commit();
    return sha;
  }

  function check(args, { title, body }) {
    const env = { ...process.env };
    delete env.PR_TITLE;
    delete env.PR_BODY;
    const { status, stderr } = spawnSync(
      process.execPath,
      [scriptPath, ...args],
      {
        cwd: dir,
        encoding: "utf8",
        env: {
          ...env,
          ...(title === undefined ? {} : { PR_TITLE: title }),
          ...(body === undefined ? {} : { PR_BODY: body }),
        },
      },
    );
    return { status, stderr };
  }

  const breakingTitle = { title: "feat(core)!: x", body: "Text" };
  const breakingBody = {
    title: "feat(core): x",
    body: "Text\n\nBREAKING CHANGE: y",
  };
  const failed = { status: 1, stderr: `${PROBLEM}\n` };
  const passed = { status: 0, stderr: "" };

  it("fails when the only unreleased entry was there before", () => {
    const sha = pullRequest({
      base: [released, waiting],
      head: [released, waiting],
    });

    assert.deepEqual(check([sha], breakingTitle), failed);
    assert.deepEqual(check([sha], breakingBody), failed);
  });

  it("fails when the entries only changed their order", () => {
    const sha = pullRequest({
      base: [released, waiting],
      head: [waiting, released],
    });

    assert.deepEqual(check([sha], breakingTitle), failed);
  });

  it("passes when the pull request adds an unreleased entry to another one", () => {
    const sha = pullRequest({
      base: [released, waiting],
      head: [released, waiting, added],
    });

    assert.deepEqual(check([sha], breakingTitle), passed);
    assert.deepEqual(check([sha], breakingBody), passed);
  });

  it("passes when the pull request adds a second unreleased entry for the same module", () => {
    const sha = pullRequest({
      base: [waiting],
      head: [
        waiting,
        {
          release: "next",
          module: "core",
          change: "G changed.",
          action: "Do H.",
        },
      ],
    });

    assert.deepEqual(check([sha], breakingTitle), passed);
  });

  it("passes when the pull request replaces the unreleased entry of another change", () => {
    const sha = pullRequest({
      base: [released, waiting],
      head: [released, added],
    });

    assert.deepEqual(check([sha], breakingTitle), passed);
  });

  it("passes when the pull request adds the file with an unreleased entry", () => {
    const sha = pullRequest({ base: null, head: [added] });

    assert.deepEqual(check([sha], breakingTitle), passed);
  });

  it("fails when the new entry already has a number", () => {
    const sha = pullRequest({
      base: [waiting],
      head: [waiting, { ...added, release: "0.148.0" }],
    });

    assert.deepEqual(check([sha], breakingTitle), failed);
  });

  it("fails when neither side has the file", () => {
    const sha = pullRequest({ base: null, head: null });

    assert.deepEqual(check([sha], breakingTitle), failed);
  });

  it("asks nothing of a pull request that is not a breaking change", () => {
    const sha = pullRequest({ base: [waiting], head: [waiting] });

    assert.deepEqual(
      check([sha], { title: "feat(core): x", body: "Text" }),
      passed,
    );
  });

  it("reads a pull request without a text", () => {
    const sha = pullRequest({ base: [waiting], head: [waiting] });

    assert.deepEqual(check([sha], { title: "feat(core): x" }), passed);
    assert.deepEqual(check([sha], { title: "feat(core)!: x" }), failed);
  });

  for (const [name, args] of [
    [
      "a commit that is not there",
      ["1111111111111111111111111111111111111111"],
    ],
    ["a name that is not a commit", ["no-such-commit"]],
    ["an empty commit", [""]],
    ["no commit", []],
  ]) {
    it(`fails for ${name} as the base, although the entry is there`, () => {
      pullRequest({ base: null, head: [added] });

      const { status, stderr } = check(args, breakingTitle);

      assert.equal(status, 1);
      assert.notEqual(stderr, "");
      assert.doesNotMatch(stderr, /Cannot find module/);
    });
  }

  it("fails when the list of the pull request is not JSON", () => {
    const sha = pullRequest({ base: [released], head: null });
    writeFileSync(
      join(dir, "gato", "breaking-changes.json"),
      '[{ "release": "next" ',
    );

    const { status, stderr } = check([sha], breakingTitle);

    assert.equal(status, 1);
    assert.notEqual(stderr, "");
    assert.doesNotMatch(stderr, /Cannot find module/);
  });
});
