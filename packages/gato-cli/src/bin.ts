/* eslint-disable no-console -- the CLI entry point: the console is its output */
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
import { doctorAgents, doctorFiles, doctorJobs } from "./commands/doctor.js";
import { eject, undoEjectFromSource } from "./commands/eject.js";
import { readlinePrompter } from "./process/prompter.js";
import { spawnRunner } from "./process/runner.js";
import { stateSync } from "./commands/state-sync.js";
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
import { GATO_STATE_PATH, readState } from "./manifest/state.js";
import {
  cliDependency,
  commandPrefix,
  createKitDir,
  kitSourceFromEnv,
  runMetaCommand,
  type CliIdentity,
} from "./cli.js";

declare const __CLI_DISTRIBUTION__: CliIdentity["distribution"];
declare const __CLI_VERSION__: string;

const identity: CliIdentity = {
  distribution: __CLI_DISTRIBUTION__,
  version: __CLI_VERSION__,
};

async function listCommand(kit: string | null): Promise<void> {
  const projectDir = process.cwd();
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
        runner: spawnRunner,
        tmpDir,
      });
      available = await readSourceManifests(kitDir);
    } catch (error) {
      availableError = error instanceof Error ? error.message : String(error);
    }
    list({ state, available, availableError, log: console.log });
  } finally {
    await rm(tmpDir, { recursive: true });
  }
}

async function ejectCommand(argv: string[]): Promise<void> {
  const { file, reason, undo, kit } = parseEjectArgs(argv);
  if (!undo) {
    await eject({
      projectDir: process.cwd(),
      file,
      reason: reason ?? "",
      now: () => new Date(),
      log: console.log,
    });
    return;
  }
  const tmpDir = await mkdtemp(join(tmpdir(), "gato-eject-"));
  try {
    await undoEjectFromSource({
      projectDir: process.cwd(),
      file,
      kitFlag: kit,
      envSource: kitSourceFromEnv(process.env),
      runner: spawnRunner,
      tmpDir,
      log: console.log,
    });
  } finally {
    await rm(tmpDir, { recursive: true });
  }
}

function printSkillLinks(report: SkillLinkReport): boolean {
  const { info, warnings } = skillLinkMessages(report);
  info.forEach((line) => console.log(line));
  warnings.forEach((line) => console.error(line));
  return info.length + warnings.length > 0;
}

function bundleKitDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../..");
}

async function main(argv: string[]): Promise<number> {
  const meta = runMetaCommand(argv, identity);
  if (meta !== null) {
    if (meta.stdout !== null) {
      console.log(meta.stdout);
    }
    if (meta.stderr !== null) {
      console.error(meta.stderr);
    }
    return meta.exitCode;
  }
  const [command] = argv;
  if (command === "state") {
    const { changed } = await stateSync(process.cwd());
    console.log(changed ? `Updated ${GATO_STATE_PATH}` : "No changes");
    return 0;
  }
  if (command === "skills") {
    printSkillLinks(
      await linkAgentSkills({
        projectDir: process.cwd(),
        platform: process.platform,
      }),
    );
    return 0;
  }
  if (command === "add") {
    const { module, kit, install } = parseAddArgs(argv.slice(1));
    await addFromSource({
      projectDir: process.cwd(),
      module,
      kitFlag: kit,
      envSource: kitSourceFromEnv(process.env),
      install,
      runner: spawnRunner,
      log: console.log,
      tmpRoot: tmpdir(),
    });
    return 0;
  }
  if (command === "remove") {
    const { module, force, install } = parseRemoveArgs(argv.slice(1));
    await remove({
      projectDir: process.cwd(),
      module,
      force,
      install,
      runner: spawnRunner,
      log: console.log,
    });
    return 0;
  }
  if (command === "doctor") {
    const doctorArgs = parseDoctorArgs(argv.slice(1));
    let exitCode: 0 | 1 = 0;
    if (doctorArgs.files) {
      ({ exitCode } = await doctorFiles({
        projectDir: process.cwd(),
        cli: commandPrefix(identity.distribution),
        log: console.log,
      }));
    }
    if (doctorArgs.jobs) {
      await doctorJobs({ projectDir: process.cwd(), log: console.log });
    }
    if (doctorArgs.agents) {
      const agents = await doctorAgents({
        projectDir: process.cwd(),
        log: console.log,
      });
      exitCode = Math.max(exitCode, agents.exitCode) as 0 | 1;
    }
    return exitCode;
  }
  if (command === "eject") {
    await ejectCommand(argv.slice(1));
    return 0;
  }
  if (command === "locales") {
    const output = await locales({
      projectDir: process.cwd(),
      ...parseLocalesArgs(argv.slice(1)),
    });
    output.forEach((line) => console.log(line));
    return 0;
  }
  if (command === "list") {
    await listCommand(parseListArgs(argv.slice(1)).kit);
    return 0;
  }
  if (command === "update") {
    const { exitCode } = await updateFromSource({
      projectDir: process.cwd(),
      args: parseUpdateArgs(argv.slice(1)),
      envSource: kitSourceFromEnv(process.env),
      bundleKitDir: bundleKitDir(),
      runner: spawnRunner,
      log: console.log,
      tmpRoot: tmpdir(),
      cliVersion: identity.version,
    });
    return exitCode;
  }
  if (command === "new") {
    const outcome = await runNew({
      argv: argv.slice(1),
      projectDir: process.cwd(),
      distribution: identity.distribution,
      kinds: SCAFFOLD_KINDS,
      runGenerate: (dir) => generate(dir).then(() => undefined),
    });
    process.stdout.write(outcome.stdout);
    process.stderr.write(outcome.stderr);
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
        cwd: process.cwd(),
      }),
      kitDir: createKitDir({
        kitFlag: kit,
        distribution: identity.distribution,
        bundleDir: dirname(fileURLToPath(import.meta.url)),
      }),
      runner: spawnRunner,
      prompter: readlinePrompter,
      log: console.log,
    });
    return 0;
  }
  const { changed, skillLinks, notes } = await generate(process.cwd());
  for (const file of changed) {
    console.log(`changed ${file}`);
  }
  const printedLinks = printSkillLinks(skillLinks);
  if (changed.length === 0 && !printedLinks) {
    console.log("No changes");
  }
  for (const note of notes) {
    console.log(note);
  }
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
