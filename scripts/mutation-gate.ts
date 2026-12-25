/* eslint-disable no-console -- a command-line script: the console is its output */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  GATO_CONFIG,
  GateConfigError,
  PROJECT_CONFIG,
  checkMutationGate,
  entryConfigFile,
  mergeGateConfigs,
  mergeReports,
  parseGateConfig,
  type GateConfig,
  type MutationReport,
} from "./lib/mutation-gate";
import { readTaskMode } from "./lib/read-task-mode";

const TASK_REPORT_DIR = "reports/mutation-task";

const DEFAULT_REPORTS = [
  "reports/mutation/mutation.json",
  "reports/mutation-integration/mutation.json",
  `${TASK_REPORT_DIR}/mutation.json`,
];

function splitTaskReports(): string[] {
  if (!existsSync(TASK_REPORT_DIR)) {
    return [];
  }
  return readdirSync(TASK_REPORT_DIR)
    .filter((name) => /^\d+$/.test(name))
    .sort((left, right) => Number(left) - Number(right))
    .map((name) => `${TASK_REPORT_DIR}/${name}/mutation.json`);
}

function findRepositoryRoot(): string {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  });
  const root = result.status === 0 ? result.stdout.trim() : "";
  return root === "" ? process.cwd() : root;
}

const repositoryRoot = findRepositoryRoot();
const isRepository = existsSync(join(repositoryRoot, "gato/gato.json"));
const taskMode = readTaskMode(repositoryRoot);

function readGateConfig(path: string): GateConfig {
  return parseGateConfig(readFileSync(path, "utf8"), path);
}

function loadConfig(): GateConfig {
  try {
    const projectConfig = existsSync(PROJECT_CONFIG)
      ? readGateConfig(PROJECT_CONFIG)
      : undefined;
    if (isRepository) {
      return mergeGateConfigs(readGateConfig(GATO_CONFIG), projectConfig);
    }
    if (existsSync(GATO_CONFIG)) {
      console.error(
        "mutation-gate.json is the GatoJS repository's list and is ignored in a project; put your own list in mutation-gate.project.json",
      );
    }
    return mergeGateConfigs({ critical: [], allowed: [] }, projectConfig);
  } catch (error) {
    if (error instanceof GateConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

const config = loadConfig();

if (!isRepository && config.critical.length === 0) {
  console.log(
    `Mutation gate: no critical files in ${PROJECT_CONFIG} (task mode: ${taskMode}); nothing to check.`,
  );
  process.exit(0);
}

const requested = process.argv.slice(2);
const reportPaths =
  requested.length > 0
    ? requested
    : [...DEFAULT_REPORTS, ...splitTaskReports()].filter((path) =>
        existsSync(path),
      );

if (reportPaths.length === 0) {
  if (!isRepository && taskMode === "light") {
    console.log(
      `Mutation gate: no mutation report (task mode: light); run npm run test:mutation:task -- <files> to check ${config.critical.join(", ")}.`,
    );
    process.exit(0);
  }
  console.error(
    "No mutation report. Run npm run test:mutation:task -- <files> or npm run test:mutation first.",
  );
  process.exit(1);
}

const report = mergeReports(
  reportPaths.map(
    (path) => JSON.parse(readFileSync(path, "utf8")) as MutationReport,
  ),
);

const entryConfig = entryConfigFile(isRepository);
const { violations, stale } = checkMutationGate(report, config);

for (const violation of violations) {
  console.error(`Untested mutant in a critical file: ${violation}`);
}
for (const entry of stale) {
  console.error(`Stale entry in ${entryConfig}: ${entry}`);
}

if (violations.length > 0 || stale.length > 0) {
  console.error(
    `Add a test that kills the mutant, or add an entry to ${entryConfig} with a reason (equivalent / message only).`,
  );
  process.exit(1);
}
console.log(`Mutation gate: OK (reports: ${reportPaths.join(", ")}).`);
