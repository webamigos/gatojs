#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { inputBaseDir, runHook, sessionDirOf } from "./hook-failure.mjs";
import {
  gitRootOf,
  pathsInside,
  phaseDirOf,
  projectRelativePaths,
  realPathOf,
} from "./project-dir.mjs";

export const PHASE_FILE = join(".gato", "phase");
export const LEGACY_PHASE_FILE = join(".superpowers", "phase");
export const PHASE_FILES = [PHASE_FILE, LEGACY_PHASE_FILE];
export const IMPLEMENT_PHASE = "implement";

const TEST_PATH = /(^|\/)(__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$/i;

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

function decide(input, filePath) {
  const sessionDir = sessionDirOf(input);
  const baseDir = inputBaseDir(input);
  const givenFile = resolve(baseDir, filePath);
  const realFile = realPathOf(filePath, baseDir);
  const projectForms = [
    ...projectRelativePaths(givenFile, sessionDir),
    ...projectRelativePaths(realFile, sessionDir),
  ];
  const formsSeenFrom = (dir) => [
    ...projectForms,
    ...pathsInside(dir, givenFile),
    ...pathsInside(dir, realFile),
  ];
  const phaseDirs = [
    phaseDirOf(realFile),
    gitRootOf(realFile),
    sessionDir,
  ].filter((dir) => dir !== null);
  const lockingPhaseFile = PHASE_FILES.find((phaseFile) =>
    phaseDirs.some((dir) => {
      const phase = readPhase(dir, phaseFile);
      return formsSeenFrom(dir).some((form) =>
        isBlocked({ tool_input: { file_path: form } }, phase),
      );
    }),
  );
  if (!lockingPhaseFile) {
    return { status: 0, stdout: "", stderr: "" };
  }
  return {
    status: 2,
    stdout: "",
    stderr:
      [
        `Blocked: implementation phase (${lockingPhaseFile} = ${IMPLEMENT_PHASE}), tests are read-only.`,
        "If a test is wrong or contradicts the spec, stop and report it instead of changing it.",
      ].join("\n") + "\n",
  };
}

if (isEntrypoint) {
  runHook("protect-tests", decide);
}
