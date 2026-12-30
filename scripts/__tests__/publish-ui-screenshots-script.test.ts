// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = path.resolve(
  import.meta.dirname,
  "../../.agents/skills/gato-ui-screenshots/scripts/publish.sh",
);

const TIMEOUT = 60_000;

const FAKE_GH = `#!/usr/bin/env node
const fs = require("node:fs");
const store = process.env.FAKE_GH_COMMENTS;
const comments = JSON.parse(fs.readFileSync(store, "utf8"));
const args = process.argv.slice(2);
const after = (flag) => args[args.indexOf(flag) + 1];
const body = () => after("-f").slice("body=".length);
const save = () => fs.writeFileSync(store, JSON.stringify(comments));

if (args.join(" ") === "repo view --json nameWithOwner -q .nameWithOwner") {
  console.log("acme/app");
} else if (args[0] === "api" && args[1] === "repos/acme/app/issues/7/comments") {
  const marker = "<!-- gato-ui-screenshots -->";
  const filtered = after("-q").includes(marker);
  comments
    .filter((comment) => !filtered || comment.body.includes(marker))
    .forEach((comment) => console.log(comment.id));
} else if (args.slice(0, 4).join(" ") === "api -X POST repos/acme/app/issues/7/comments") {
  comments.push({ id: 502, body: body() });
  save();
} else if (args.slice(0, 4).join(" ") === "api -X PATCH repos/acme/app/issues/comments/502") {
  comments.find((comment) => comment.id === 502).body = body();
  save();
} else {
  console.error("unexpected gh call: " + args.join(" "));
  process.exit(1);
}
`;

let dir: string;
let clone: string;
let origin: string;
let images: string;
let comments: string;
let env: NodeJS.ProcessEnv;

function run(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", env });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

function publish() {
  run("bash", [script, "7", images], clone);
}

function publishedCommit(): string {
  return run("git", ["rev-parse", "refs/heads/ui-screenshots"], origin);
}

function publishedFile(commit: string, file: string): string {
  return run("git", ["show", `${commit}:${file}`], origin);
}

function pullRequestComments(): { id: number; body: string }[] {
  return JSON.parse(fs.readFileSync(comments, "utf8"));
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "publish-ui-screenshots-"));
  clone = path.join(dir, "clone");
  origin = path.join(dir, "origin.git");
  images = path.join(dir, "images");
  comments = path.join(dir, "comments.json");
  const bin = path.join(dir, "bin");
  const temporary = path.join(dir, "tmp");
  for (const folder of [clone, images, bin, temporary]) {
    fs.mkdirSync(folder);
  }

  env = {
    NODE_ENV: "test",
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    HOME: dir,
    TMPDIR: temporary,
    FAKE_GH_COMMENTS: comments,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_AUTHOR_NAME: "Tester",
    GIT_AUTHOR_EMAIL: "tester@example.com",
    GIT_COMMITTER_NAME: "Tester",
    GIT_COMMITTER_EMAIL: "tester@example.com",
  };

  fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  fs.writeFileSync(
    comments,
    JSON.stringify([{ id: 501, body: "Looks good to me" }]),
  );
  fs.writeFileSync(path.join(images, "list-light.png"), "light one");
  fs.writeFileSync(path.join(images, "list-dark.png"), "dark one");

  run("git", ["init", "-q", "--bare", origin], dir);
  run("git", ["init", "-q"], clone);
  fs.writeFileSync(path.join(clone, "README.md"), "app\n");
  run("git", ["add", "-A"], clone);
  run("git", ["commit", "-q", "-m", "first"], clone);
  run("git", ["remote", "add", "origin", origin], clone);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("publish.sh of the UI screenshots skill", () => {
  it(
    "shows the images through links that a signed-in reviewer of a private repository can open",
    () => {
      publish();

      const sha = publishedCommit();
      const [, comment] = pullRequestComments();
      expect(sha).toMatch(/^[0-9a-f]{40}$/);
      expect(comment.body).toContain(
        `![](https://github.com/acme/app/blob/${sha}/pr-7/list-light.png?raw=true)`,
      );
      expect(comment.body).toContain(
        `![](https://github.com/acme/app/blob/${sha}/pr-7/list-dark.png?raw=true)`,
      );
      expect(comment.body).not.toContain("raw.githubusercontent.com");
      expect(publishedFile(sha, "pr-7/list-light.png")).toBe("light one");
      expect(publishedFile(sha, "pr-7/list-dark.png")).toBe("dark one");
    },
    TIMEOUT,
  );

  it(
    "edits its own comment on the second run and links the new commit",
    () => {
      publish();
      const firstSha = publishedCommit();
      fs.writeFileSync(path.join(images, "list-light.png"), "light two");

      publish();

      const secondSha = publishedCommit();
      const [other, own, ...more] = pullRequestComments();
      expect(secondSha).not.toBe(firstSha);
      expect(other).toEqual({ id: 501, body: "Looks good to me" });
      expect(own.id).toBe(502);
      expect(more).toEqual([]);
      expect(own.body).toContain(
        `![](https://github.com/acme/app/blob/${secondSha}/pr-7/list-light.png?raw=true)`,
      );
      expect(own.body).toContain(
        `![](https://github.com/acme/app/blob/${secondSha}/pr-7/list-dark.png?raw=true)`,
      );
      expect(own.body).not.toContain(firstSha);
      expect(publishedFile(secondSha, "pr-7/list-light.png")).toBe("light two");
    },
    TIMEOUT,
  );
});
