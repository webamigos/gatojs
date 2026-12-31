/* eslint-disable no-console -- the CLI entry point: the console is its output */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  parseAddArgs,
  parseCreateArgs,
  parseDoctorArgs,
  parseEjectArgs,
  parseListArgs,
  parseLocalesArgs,
  parseRemoveArgs,
  parseUpdateArgs,
} from "./args.js";
import { addFromSource } from "./commands/add.js";
import { create } from "./commands/create.js";
import {
  doctorAgents,
  doctorFiles,
  doctorFlags,
  doctorJobs,
  doctorJobsHint,
  doctorLocalCli,
} from "./commands/doctor.js";
import { eject, undoEjectFromSource } from "./commands/eject.js";
import { readlinePrompter } from "./process/prompter.js";
import { spawnRunner } from "./process/runner.js";
import { stateSync } from "./commands/state-sync.js";
import { subfolder } from "./commands/subfolder.js";
import { execGit } from "./process/git.js";
import { generate } from "./generate/index.js";
import { linkAgentSkills, skillLinkMessages } from "./skills/links.js";
import type { SkillLinkReport } from "./skills/links.js";
import { list } from "./commands/list.js";
import { locales } from "./commands/locales.js";
import { remove } from "./commands/remove.js";
import { updateFromSource } from "./commands/update.js";
import { readSourceManifests } from "./source/config.js";
import { resolveSource } from "./source/fetch.js";
import { runNew } from "./scaffold/index.js";
import { SCAFFOLD_KINDS } from "./scaffold/kinds/index.js";
import { fileFromUserDir, findProjectDir } from "./manifest/project-dir.js";
import { GATO_STATE_PATH, readState } from "./manifest/state.js";
import {
  cliDependency,
  createKitDir,
  GATO_COMMAND,
  kitSourceFromEnv,
  runMetaCommand,
  runnableCommands,
  type CliIdentity,
} from "./cli.js";

declare const __CLI_DISTRIBUTION__: CliIdentity["distribution"];
declare const __CLI_VERSION__: string;

const identity: CliIdentity = {
  distribution: __CLI_DISTRIBUTION__,
  version: __CLI_VERSION__,
};

const userDir = process.cwd();
const projectDir =
  process.argv[2] === "create" ? userDir : findProjectDir(userDir);

function runnableHere(text: string): string {
  return runnableCommands(text, {
    binInstalled: existsSync(join(projectDir, "node_modules/.bin/gato")),
    bundlePresent: existsSync(join(projectDir, ".gato/bin/gato.mjs")),
  });
}

function printLine(line: string): void {
  console.log(runnableHere(line));
}

function printError(line: string): void {
  console.error(runnableHere(line));
}

function checkLocalCli(): Promise<void> {
  return doctorLocalCli({ projectDir, log: printLine });
}

async function listCommand(kit: string | null): Promise<void> {
  const state = await readState(projectDir);
  const tmpDir = await mkdtemp(join(tmpdir(), "gato-list-"));
  try {
    let available: Awaited<ReturnType<typeof readSourceManifests>> | null =
      null;
    let availableError: string | null = null;
    try {
      const kitDir = await resolveSource({
        kitFlag: kit,
        envSource: kitSourceFromEnv(process.env),
        state,
        projectDir,
        runner: spawnRunner,
        tmpDir,
      });
      available = await readSourceManifests(kitDir);
    } catch (error) {
      availableError = error instanceof Error ? error.message : String(error);
    }
    list({ state, available, availableError, log: printLine });
  } finally {
    await rm(tmpDir, { recursive: true });
  }
}

async function ejectCommand(argv: string[]): Promise<void> {
  const { file: givenFile, reason, undo, kit } = parseEjectArgs(argv);
  const file = fileFromUserDir({ projectDir, userDir, file: givenFile });
  if (!undo) {
    await eject({
      projectDir,
      file,
      reason: reason ?? "",
      now: () => new Date(),
      log: printLine,
    });
    return;
  }
  const tmpDir = await mkdtemp(join(tmpdir(), "gato-eject-"));
  try {
    await undoEjectFromSource({
      projectDir,
      file,
      kitFlag: kit,
      envSource: kitSourceFromEnv(process.env),
      runner: spawnRunner,
      tmpDir,
      log: printLine,
    });
  } finally {
    await rm(tmpDir, { recursive: true });
  }
}

function printSkillLinks(report: SkillLinkReport): boolean {
  const { info, warnings } = skillLinkMessages(report);
  info.forEach((line) => printLine(line));
  warnings.forEach((line) => printError(line));
  return info.length + warnings.length > 0;
}

function bundleKitDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../..");
}

async function main(argv: string[]): Promise<number> {
  const meta = runMetaCommand(argv, identity);
  if (meta !== null) {
    if (meta.stdout !== null) {
      printLine(meta.stdout);
    }
    if (meta.stderr !== null) {
      printError(meta.stderr);
    }
    return meta.exitCode;
  }
  const [command] = argv;
  if (command === "state") {
    const { changed } = await stateSync(projectDir);
    printLine(changed ? `Updated ${GATO_STATE_PATH}` : "No changes");
    return 0;
  }
  if (command === "subfolder") {
    return subfolder({ projectDir, log: printLine, runGit: execGit });
  }
  if (command === "skills") {
    printSkillLinks(
      await linkAgentSkills({
        projectDir,
        platform: process.platform,
      }),
    );
    return 0;
  }
  if (command === "add") {
    const { modules, kit, install } = parseAddArgs(argv.slice(1));
    await addFromSource({
      projectDir,
      modules,
      kitFlag: kit,
      envSource: kitSourceFromEnv(process.env),
      install,
      runner: spawnRunner,
      log: printLine,
      tmpRoot: tmpdir(),
    });
    return 0;
  }
  if (command === "remove") {
    const { module, force, install } = parseRemoveArgs(argv.slice(1));
    await remove({
      projectDir,
      module,
      force,
      install,
      runner: spawnRunner,
      log: printLine,
    });
    return 0;
  }
  if (command === "doctor") {
    const doctorArgs = parseDoctorArgs(argv.slice(1));
    const withoutFlag = !Object.values(doctorArgs).includes(true);
    let exitCode: 0 | 1 = 0;
    if (doctorArgs.files || withoutFlag) {
      ({ exitCode } = await doctorFiles({
        projectDir,
        cli: GATO_COMMAND,
        log: printLine,
      }));
      await doctorFlags({ projectDir, log: printLine });
    }
    if (doctorArgs.jobs) {
      await doctorJobs({ projectDir, log: printLine });
    }
    if (doctorArgs.agents || withoutFlag) {
      const agents = await doctorAgents({
        projectDir,
        log: printLine,
      });
      exitCode = Math.max(exitCode, agents.exitCode) as 0 | 1;
    }
    await checkLocalCli();
    if (withoutFlag) {
      await doctorJobsHint({ projectDir, cli: GATO_COMMAND, log: printLine });
    }
    return exitCode;
  }
  if (command === "eject") {
    await ejectCommand(argv.slice(1));
    return 0;
  }
  if (command === "locales") {
    const output = await locales({
      projectDir,
      ...parseLocalesArgs(argv.slice(1)),
    });
    output.forEach((line) => printLine(line));
    return 0;
  }
  if (command === "list") {
    await listCommand(parseListArgs(argv.slice(1)).kit);
    return 0;
  }
  if (command === "update") {
    const { exitCode } = await updateFromSource({
      projectDir,
      args: parseUpdateArgs(argv.slice(1)),
      envSource: kitSourceFromEnv(process.env),
      bundleKitDir: bundleKitDir(),
      runner: spawnRunner,
      log: printLine,
      tmpRoot: tmpdir(),
      cliVersion: identity.version,
      afterUpdate: checkLocalCli,
    });
    return exitCode;
  }
  if (command === "new") {
    const outcome = await runNew({
      argv: argv.slice(1),
      projectDir,
      kinds: SCAFFOLD_KINDS,
      runGenerate: (dir) => generate(dir).then(() => undefined),
    });
    process.stdout.write(runnableHere(outcome.stdout));
    process.stderr.write(runnableHere(outcome.stderr));
    return outcome.exitCode;
  }
  if (command === "create") {
    const { kit, cliSource, ...parsed } = parseCreateArgs(argv.slice(1));
    await create({
      ...parsed,
      cliSource: cliSource === null ? null : resolve(cliSource),
      cliDependency: cliDependency({
        distribution: identity.distribution,
        version: identity.version,
        cliSource,
        cwd: userDir,
      }),
      kitDir: createKitDir({
        kitFlag: kit,
        distribution: identity.distribution,
        bundleDir: dirname(fileURLToPath(import.meta.url)),
      }),
      runner: spawnRunner,
      prompter: readlinePrompter,
      log: printLine,
    });
    return 0;
  }
  const { changed, skillLinks, notes } = await generate(projectDir);
  for (const file of changed) {
    printLine(`changed ${file}`);
  }
  const printedLinks = printSkillLinks(skillLinks);
  if (changed.length === 0 && !printedLinks) {
    printLine("No changes");
  }
  for (const note of notes) {
    printLine(note);
  }
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    printError(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  },
);
