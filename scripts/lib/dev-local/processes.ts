import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { GatoConfig } from "../../../src/shared/lib/modules/gato-config";
import type { GatoDevProcess } from "../../../src/shared/lib/modules/gato-config-dev";
import { managedEnvKeys } from "./env-file";

const NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
const ENV_NAME_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
const TAKEN_NAMES = ["app", "worker"];

function nameProblem(name: string, earlier: GatoDevProcess[]): string | null {
  if (TAKEN_NAMES.includes(name)) {
    return `"${name}" is taken by dev:local`;
  }
  if (!NAME_PATTERN.test(name)) {
    return `must be lowercase letters, digits and hyphens, starting with a letter: ${name}`;
  }
  return earlier.some((process) => process.name === name)
    ? `duplicates ${name}`
    : null;
}

function envNameProblem(
  value: string,
  example: string,
  reserved: readonly string[],
): string | null {
  if (!ENV_NAME_PATTERN.test(value)) {
    return `must be an environment variable name such as ${example}: ${value}`;
  }
  return reserved.includes(value) ? `${value} is set by dev:local` : null;
}

function urlEnvProblem(
  urlEnv: string,
  earlier: GatoDevProcess[],
): string | null {
  const owner = earlier.find((process) => process.urlEnv === urlEnv);
  return (
    envNameProblem(urlEnv, "REPORTS_SERVICE_URL", [
      "PORT",
      ...managedEnvKeys,
    ]) ??
    (owner === undefined ? null : `${urlEnv} is already used by ${owner.name}`)
  );
}

function cwdProblem(root: string, cwd: string | undefined): string | null {
  const directory = resolve(root, cwd ?? ".");
  return existsSync(directory) && statSync(directory).isDirectory()
    ? null
    : `folder not found: ${cwd}`;
}

export function devProcessProblems(root: string, config: GatoConfig): string[] {
  const processes = config.dev?.processes ?? [];
  return processes.flatMap((process, index) => {
    const earlier = processes.slice(0, index);
    const wrongName = nameProblem(process.name, earlier);
    const position = `dev.processes[${index}]`;
    const label =
      wrongName === null ? `dev.processes.${process.name}` : position;
    const fields: [string, string | null][] = [
      [`${position}.name`, wrongName],
      [
        `${label}.command`,
        process.command.trim() === "" ? "must not be blank" : null,
      ],
      [
        `${label}.portEnv`,
        envNameProblem(process.portEnv, "PORT", managedEnvKeys),
      ],
      [`${label}.urlEnv`, urlEnvProblem(process.urlEnv, earlier)],
      [`${label}.cwd`, cwdProblem(root, process.cwd)],
    ];
    return fields.flatMap(([field, problem]) =>
      problem === null ? [] : [`${field}: ${problem}`],
    );
  });
}
