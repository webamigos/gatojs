import { execFileSync } from "node:child_process";
import { z } from "zod";
import {
  describeBreakingChange,
  markedBreakingChanges,
  type WebhookSchemaSnapshot,
} from "@/shared/lib/events/webhook-schemas";

export interface ReleaseBaseline {
  tag: string;
  baseline: WebhookSchemaSnapshot | null;
  baselineFormat: number;
}

const SNAPSHOT_FILE = "webhook-schemas.gato.json";
const FORMAT_FILE = "gato/gato.json";
const RELEASE_TAG = "v[0-9]*";

const NO_TAG = `no release tag matching "${RELEASE_TAG}" is reachable from HEAD, so the released webhook payloads cannot be read; fetch the full history with tags (git fetch --unshallow --tags, or fetch-depth: 0 in actions/checkout)`;
const NEEDS_MARKER =
  "mark it deprecated in a release first (.meta({ deprecated: true }) on the field, webhookDeprecated on the event), then change it with a gatoFormat bump";
const NEEDS_FORMAT = "a breaking change needs a gatoFormat bump";

const snapshotSchema = z.record(z.string(), z.unknown());
const formatSchema = z.object({ gatoFormat: z.number().int() });

function git(repoDir: string, ...args: string[]): string {
  // WHY: a git hook exports GIT_DIR, which would point these commands at another repository.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  return execFileSync("git", args, {
    cwd: repoDir,
    encoding: "utf8",
    stdio: "pipe",
    env: { ...env, NODE_ENV: process.env.NODE_ENV },
  }).trim();
}

function findReleaseTag(repoDir: string): string | undefined {
  const reachable = git(
    repoDir,
    "tag",
    "--list",
    RELEASE_TAG,
    "--merged",
    "HEAD",
  );
  return reachable === ""
    ? undefined
    : git(
        repoDir,
        "describe",
        "--tags",
        "--abbrev=0",
        "--match",
        RELEASE_TAG,
        "HEAD",
      );
}

function readReleased(repoDir: string, tag: string, file: string): unknown {
  const found = git(
    repoDir,
    "ls-tree",
    "--full-tree",
    "--name-only",
    tag,
    "--",
    file,
  );
  return found === ""
    ? undefined
    : JSON.parse(git(repoDir, "show", `${tag}:${file}`));
}

export function readReleaseBaseline({
  repoDir,
  env,
}: {
  repoDir: string;
  env: Readonly<Record<string, string | undefined>>;
}): ReleaseBaseline | { skipReason: string } {
  const tag = findReleaseTag(repoDir);
  if (tag === undefined) {
    if (env.CI) {
      throw new Error(NO_TAG);
    }
    return { skipReason: NO_TAG };
  }
  const snapshot = readReleased(repoDir, tag, SNAPSHOT_FILE);
  return {
    tag,
    baseline: snapshot === undefined ? null : snapshotSchema.parse(snapshot),
    baselineFormat: formatSchema.parse(readReleased(repoDir, tag, FORMAT_FILE))
      .gatoFormat,
  };
}

export function releaseBaselineProblems({
  tag,
  baseline,
  current,
  baselineFormat,
  currentFormat,
}: ReleaseBaseline & {
  current: WebhookSchemaSnapshot;
  currentFormat: number;
}): string[] {
  return markedBreakingChanges(baseline ?? {}, current).flatMap((change) => {
    const since = `${describeBreakingChange(change)} since ${tag}`;
    if (!change.previouslyDeprecated) {
      return [`${since}; ${NEEDS_MARKER}`];
    }
    return currentFormat > baselineFormat ? [] : [`${since}; ${NEEDS_FORMAT}`];
  });
}
