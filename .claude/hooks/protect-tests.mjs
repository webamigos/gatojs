#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { gitRootOf, phaseDirOf } from "./project-dir.mjs";

export const PHASE_FILE = join(".gato", "phase");
export const LEGACY_PHASE_FILE = join(".superpowers", "phase");
export const PHASE_FILES = [PHASE_FILE, LEGACY_PHASE_FILE];
export const IMPLEMENT_PHASE = "implement";

const TEST_PATH = /(^|\/)(__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$/;

export function isTestPath(path) {
  return TEST_PATH.test(path.replaceAll("\\", "/"));
}

export function readPhase(projectDir, phaseFile = PHASE_FILE) {
  const file = join(projectDir, phaseFile);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
}

export function isBlocked({ tool_input }, phase) {
  return phase === IMPLEMENT_PHASE && isTestPath(tool_input?.file_path ?? "");
}

const isEntrypoint =
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (isEntrypoint) {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const sessionDir =
    process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
  const filePath = input.tool_input?.file_path ?? "";
  const phaseDirs = [
    phaseDirOf(filePath),
    gitRootOf(filePath),
    sessionDir,
  ].filter((dir) => dir !== null);
  const lockingPhaseFile = PHASE_FILES.find((phaseFile) =>
    phaseDirs.some((dir) => isBlocked(input, readPhase(dir, phaseFile))),
  );
  if (lockingPhaseFile) {
    process.stderr.write(
      [
        `Blocked: implementation phase (${lockingPhaseFile} = ${IMPLEMENT_PHASE}), tests are read-only.`,
        "If a test is wrong or contradicts the spec, stop and report it instead of changing it.",
      ].join("\n") + "\n",
    );
    process.exit(2);
  }
}
