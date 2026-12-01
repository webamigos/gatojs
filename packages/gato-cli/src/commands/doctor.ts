import { readFile } from "node:fs/promises";
import { checkGatoFiles } from "../doctor/files.js";
import type { GatoFilesReport } from "../doctor/files.js";
import { FILE_PROTECTION_MODE } from "../doctor/mode.js";
import type { FileProtectionMode } from "../doctor/mode.js";
import { readKitState } from "../manifest/kit-state.js";
import { insideProject } from "./remove.js";

// WHY: mirrors TARGET_ENVS and the NODE_ENV derivation in @gatojs/env (packages/env/src/target-env.ts);
// that package ships TypeScript sources only, so the bundled CLI keeps its own copy.
const TARGET_ENVS = [
  "local",
  "test",
  "e2e",
  "ci",
  "staging",
  "production",
] as const;

const TARGET_ENV_DERIVED_FROM_NODE_ENV: Readonly<Record<string, string>> = {
  development: "local",
  test: "test",
  production: "production",
};

type ProcessEnv = Record<string, string | undefined>;

function derivedTargetEnv(nodeEnv: string | undefined): string {
  return TARGET_ENV_DERIVED_FROM_NODE_ENV[nodeEnv ?? "development"] ?? "local";
}

export function targetEnvReportLine(env: ProcessEnv): string {
  const explicit = env.TARGET_ENV?.trim().toLowerCase() ?? "";
  if (explicit === "") {
    return `TARGET_ENV: ${derivedTargetEnv(env.NODE_ENV)} (derived from NODE_ENV)`;
  }
  if (!(TARGET_ENVS as readonly string[]).includes(explicit)) {
    return `TARGET_ENV: invalid "${explicit}" (one of ${TARGET_ENVS.join(", ")})`;
  }
  return `TARGET_ENV: ${explicit}`;
}

export type DoctorFilesSettings = { mode: FileProtectionMode; cli: string };

function nextSteps(path: string, cli: string): string[] {
  return [
    `    revert: ${cli} eject --undo ${path} (or git checkout HEAD -- ${path})`,
    `    keep the change: ${cli} eject ${path} --reason "<why>"`,
  ];
}

function ejectedLine(entry: GatoFilesReport["ejected"][number]): string {
  const state = entry.unchanged ? "unchanged" : "changed";
  return `  ejected   ${entry.path} (${state}): ${entry.reason}`;
}

export function doctorFilesReport(
  report: GatoFilesReport,
  { mode, cli }: DoctorFilesSettings,
): { exitCode: 0 | 1; lines: string[] } {
  const problems =
    report.modified.length + report.deleted.length + report.staleEjected.length;
  const lines = [
    ...report.modified.flatMap((path) => [
      `  modified  ${path}`,
      ...nextSteps(path, cli),
    ]),
    ...report.deleted.flatMap((path) => [
      `  deleted   ${path}`,
      ...nextSteps(path, cli),
    ]),
    ...report.ejected.map(ejectedLine),
    ...report.staleEjected.map(
      (path) =>
        `  stale     ${path}: no longer a GatoJS file; remove it from ejected in .wa/kit.json`,
    ),
  ];
  if (lines.length === 0) {
    return { exitCode: 0, lines: ["GatoJS files: no changes"] };
  }
  const footer =
    problems === 0
      ? []
      : [
          "Before changing a GatoJS file, look for an extension point in EXTENSION_POINTS.md (when present).",
        ];
  const warning =
    mode === "warn" && problems > 0
      ? [
          "This is a warning for now; a later GatoJS release makes verify fail on these files.",
        ]
      : [];
  return {
    exitCode: mode === "block" && problems > 0 ? 1 : 0,
    lines: ["GatoJS files:", ...lines, ...footer, ...warning],
  };
}

async function readIfExists(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function doctorFiles(options: {
  projectDir: string;
  mode?: FileProtectionMode;
  cli: string;
  log: (line: string) => void;
  env?: ProcessEnv;
}): Promise<{ exitCode: 0 | 1 }> {
  const { projectDir } = options;
  const state = await readKitState(projectDir);
  const report = await checkGatoFiles({
    state,
    readProject: async (path) =>
      readIfExists(await insideProject(projectDir, path)),
  });
  const { exitCode, lines } = doctorFilesReport(report, {
    mode: options.mode ?? FILE_PROTECTION_MODE,
    cli: options.cli,
  });
  options.log(targetEnvReportLine(options.env ?? process.env));
  lines.forEach((line) => options.log(line));
  return { exitCode };
}
