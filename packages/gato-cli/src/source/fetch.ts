import { join, resolve } from "node:path";
import type { GatoState } from "../manifest/schema.js";
import type { Runner } from "../process/runner.js";
import { readSourceConfig } from "./config.js";
import type { SourceConfig } from "./config.js";

const REMOTE_PREFIXES = ["https://", "ssh://", "file://", "git@"];

function isRemote(source: string): boolean {
  return REMOTE_PREFIXES.some((prefix) => source.startsWith(prefix));
}

function looksLikeTransport(source: string): boolean {
  return source.includes("://") || source.includes("::");
}

async function cloneKit(input: {
  source: string;
  version: string;
  runner: Runner;
  tmpDir: string;
  name: string;
}): Promise<string> {
  const target = join(input.tmpDir, input.name);
  try {
    await input.runner(
      "git",
      [
        "-c",
        "advice.detachedHead=false",
        "clone",
        ...(isRemote(input.source) ? ["--depth", "1"] : []),
        "--branch",
        `v${input.version}`,
        "--quiet",
        "--",
        input.source,
        target,
      ],
      input.tmpDir,
    );
  } catch (error) {
    throw new Error(
      `Could not fetch GatoJS v${input.version} from ${input.source}. Check access (gh auth status) or pass --source <path>`,
      { cause: error },
    );
  }
  return target;
}

type CloneInput = {
  source: string;
  version: string;
  runner: Runner;
  tmpDir: string;
  name: string;
};

export async function cloneSourceCheckout(
  input: CloneInput,
): Promise<{ dir: string; config: SourceConfig }> {
  const target = await cloneKit(input);
  const config = await readSourceConfig(target);
  if (config.version !== input.version) {
    throw new Error(
      `GatoJS checkout in ${target} has version ${config.version}, expected ${input.version}`,
    );
  }
  return { dir: target, config };
}

export async function cloneSourceVersion(input: CloneInput): Promise<string> {
  return (await cloneSourceCheckout(input)).dir;
}

export function sourceLocation(input: {
  kitFlag: string | null;
  envSource: string | undefined;
  state: GatoState;
  projectDir?: string;
}): string {
  const fromUser = input.kitFlag ?? input.envSource;
  const source = fromUser ?? input.state.kitRepo;
  if (
    source.startsWith("-") ||
    (!isRemote(source) && looksLikeTransport(source))
  ) {
    throw new Error(`Invalid GatoJS source: ${source}`);
  }
  if (isRemote(source)) {
    return source;
  }
  return fromUser === undefined
    ? resolve(input.projectDir ?? "", source)
    : resolve(source);
}

export async function resolveSource(input: {
  kitFlag: string | null;
  envSource: string | undefined;
  state: GatoState;
  projectDir?: string;
  runner: Runner;
  tmpDir: string;
}): Promise<string> {
  const { state } = input;
  const source = sourceLocation(input);
  if (isRemote(source)) {
    // WHY: dotychczasowy kontrakt nie sprawdza wersji zdalnego klonu; cloneSourceVersion by to zmienił
    return cloneKit({
      source,
      version: state.kitVersion,
      runner: input.runner,
      tmpDir: input.tmpDir,
      name: "gato",
    });
  }
  const config = await readSourceConfig(source);
  if (config.version !== state.kitVersion) {
    throw new Error(
      `GatoJS checkout in ${source} has version ${config.version}, the project uses ${state.kitVersion}`,
    );
  }
  return source;
}
