import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ModuleVersion, PullRequest } from "./release-body";

type ReleaseBodyModule = typeof import("./release-body");

const REPOSITORY = "webamigos/gatojs";
const PACKAGES = ["gato-cli", "create-gato-app"];
const USAGE =
  "Usage: node scripts/gato/release-body-cli.ts <tag>... [--out <dir>] [--apply]\n";

type Options = { tags: string[]; outDir?: string; apply: boolean };

function run(command: string, args: string[]): string {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function parseOptions(args: string[]): Options {
  const tags: string[] = [];
  let outDir: string | undefined;
  let apply = false;
  const queue = [...args];
  for (let arg = queue.shift(); arg !== undefined; arg = queue.shift()) {
    if (arg === "--apply") {
      apply = true;
    } else if (arg === "--out") {
      outDir = queue.shift();
      if (!outDir) {
        throw new Error("--out needs a directory");
      }
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option ${arg}`);
    } else {
      tags.push(arg);
    }
  }
  if (tags.length === 0) {
    throw new Error("Give at least one tag");
  }
  return { tags, outDir, apply };
}

function previousTag(tag: string): string {
  return run("git", [
    "describe",
    "--tags",
    "--abbrev=0",
    "--match",
    "v*",
    `${tag}^`,
  ]).trim();
}

function currentBody(tag: string): string {
  const release = JSON.parse(
    run("gh", ["release", "view", tag, "--repo", REPOSITORY, "--json", "body"]),
  ) as { body: string };
  return release.body.replace(/\r\n/g, "\n");
}

function pullRequest(number: number): PullRequest {
  const pull = JSON.parse(
    run("gh", [
      "pr",
      "view",
      String(number),
      "--repo",
      REPOSITORY,
      "--json",
      "number,closingIssuesReferences",
    ]),
  ) as { number: number; closingIssuesReferences: { number: number }[] };
  return {
    number: pull.number,
    closingIssues: pull.closingIssuesReferences.map((issue) => issue.number),
  };
}

function pullsBetween(
  bodies: ReleaseBodyModule,
  from: string,
  to: string,
): PullRequest[] {
  const subjects = run("git", ["log", "--format=%s", `${from}..${to}`])
    .split("\n")
    .filter((subject) => subject !== "");
  return bodies.pullNumbersFromSubjects(subjects).map(pullRequest);
}

function modulesAt(ref: string): Record<string, ModuleVersion> {
  const paths = run("git", ["ls-tree", "--name-only", ref, "gato/modules/"])
    .split("\n")
    .filter((path) => path.endsWith(".json"));
  const modules: Record<string, ModuleVersion> = {};
  for (const path of paths) {
    const manifest = JSON.parse(run("git", ["show", `${ref}:${path}`])) as {
      name?: string;
      version: string;
      requiresCore?: string;
    };
    const name = manifest.name ?? basename(path, ".json");
    modules[name] = manifest.requiresCore
      ? { version: manifest.version, requiresCore: manifest.requiresCore }
      : { version: manifest.version };
  }
  return modules;
}

function packagesAt(ref: string): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const name of PACKAGES) {
    const path = `packages/${name}/package.json`;
    if (run("git", ["ls-tree", "--name-only", ref, path]).trim() === "") {
      continue;
    }
    const manifest = JSON.parse(run("git", ["show", `${ref}:${path}`])) as {
      version: string;
    };
    versions[name] = manifest.version;
  }
  return versions;
}

function applyBody(tag: string, body: string): void {
  const directory = mkdtempSync(join(tmpdir(), "release-body-"));
  const file = join(directory, `${tag}.md`);
  try {
    writeFileSync(file, body);
    run("gh", [
      "release",
      "edit",
      tag,
      "--repo",
      REPOSITORY,
      "--notes-file",
      file,
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function releaseBody(
  bodies: ReleaseBodyModule,
  tag: string,
  options: Options,
): string {
  const previous = previousTag(tag);
  const body = currentBody(tag);
  const rendered = bodies.renderReleaseBody({
    version: tag.replace(/^v/, ""),
    repository: REPOSITORY,
    currentBody: body,
    pulls: pullsBetween(bodies, previous, tag),
    modulesBefore: modulesAt(previous),
    modulesAfter: modulesAt(tag),
    packagesBefore: packagesAt(previous),
    packagesAfter: packagesAt(tag),
  });
  if (options.outDir) {
    mkdirSync(options.outDir, { recursive: true });
    writeFileSync(join(options.outDir, `${tag}.md`), rendered);
  }
  if (options.apply) {
    if (rendered === body) {
      return "unchanged";
    }
    applyBody(tag, rendered);
    return "updated";
  }
  if (options.outDir) {
    return "written";
  }
  return rendered === body ? "unchanged" : "differs";
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  // WHY: plain node in the release job strips types but does not rewrite import extensions,
  // and tsconfig forbids ".ts" in import paths, so the pure module loads through a URL.
  const bodies = (await import(
    new URL("./release-body.ts", import.meta.url).href
  )) as ReleaseBodyModule;
  for (const tag of options.tags) {
    const status = releaseBody(bodies, tag, options);
    process.stdout.write(`${tag} ${status}\n`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n${USAGE}`);
  process.exitCode = 1;
});
