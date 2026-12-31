import { resolve } from "node:path";

export type CliDistribution = "npm" | "bundle";

export const GATO_COMMAND = "npx gato";

export type CliIdentity = { distribution: CliDistribution; version: string };

export type MetaOutcome = {
  exitCode: number;
  stdout: string | null;
  stderr: string | null;
};

const HELP_ALIASES = ["help", "--help", "-h"];
const VERSION_ALIASES = ["version", "--version", "-v"];
const COMMANDS = [
  "create",
  "add",
  "remove",
  "list",
  "update",
  "generate",
  "locales",
  "doctor",
  "eject",
  "new",
  "subfolder",
];

export function usage(): string {
  return [
    `Usage: ${GATO_COMMAND} <command> [options]`,
    "",
    "Commands:",
    `  npx gato-cli@latest create <dir> [--modules <a,b>] [--locales <codes>] [--default-locale <code>] [--title <title>] [--name <slug>] [--admin-email <email>] [--setup] [--yes] [--no-install] [--no-git] [--source <path>] [--cli-source <tarball>]`,
    `  ${GATO_COMMAND} add <module...> [--source <path|url>] [--no-install]`,
    `  ${GATO_COMMAND} remove <module> [--force] [--no-install]`,
    `  ${GATO_COMMAND} list [--source <path|url>]`,
    `  ${GATO_COMMAND} update <version|latest> [--source <path|url>] [--dry-run] [--no-install]`,
    `  ${GATO_COMMAND} generate`,
    `  ${GATO_COMMAND} new <kind> <args> [--dry-run] [--json] [--no-generate]`,
    `  ${GATO_COMMAND} new feature <name> [--icon <lucide-name>] [--no-page]`,
    `  ${GATO_COMMAND} new model <feature> <Name> [--table <name>] [--archivable] [--archive-reason]`,
    `  ${GATO_COMMAND} new page <feature> <path> [--query <name>]`,
    `  ${GATO_COMMAND} new query <feature> <name> [--kind list|get] [--model <Name>]`,
    `  ${GATO_COMMAND} new command <feature> <name> [--kind create|update|delete|archive|restore|custom] [--model <Name>] [--permission <key>] [--event <name>] [--reason required|optional]`,
    `  ${GATO_COMMAND} new mcp-tool <feature> <name> [--kind list|get] [--model <Name>] [--query <name>] [--permission <key>]`,
    `  ${GATO_COMMAND} new workflow <feature> <name> [--model <Name>]`,
    `  ${GATO_COMMAND} locales [<codes>] [--default <code>]`,
    `  ${GATO_COMMAND} locales fill <code>`,
    `  ${GATO_COMMAND} doctor [--files | --jobs | --agents]`,
    `  ${GATO_COMMAND} eject <file> --reason "<why>"`,
    `  ${GATO_COMMAND} eject --undo <file> [--source <path|url>]`,
    `  ${GATO_COMMAND} state sync`,
    `  ${GATO_COMMAND} skills link`,
    `  ${GATO_COMMAND} subfolder`,
    `  ${GATO_COMMAND} help`,
    `  ${GATO_COMMAND} version`,
    "",
    "add, list, update and eject --undo read GatoJS from --source, then GATO_SOURCE,",
    "then the gatoRepo from .gato/state.json at tag v<gatoVersion>.",
  ].join("\n");
}

const SUBCOMMANDS: Record<string, string> = {
  state: "sync",
  skills: "link",
};

function isKnownCommand(argv: string[]): boolean {
  const [command, subcommand] = argv;
  if (Object.hasOwn(SUBCOMMANDS, command)) {
    return subcommand === SUBCOMMANDS[command];
  }
  return COMMANDS.includes(command);
}

function unknownCommandName(argv: string[]): string {
  return Object.hasOwn(SUBCOMMANDS, argv[0])
    ? argv.slice(0, 2).join(" ")
    : argv[0];
}

export function runMetaCommand(
  argv: string[],
  identity: CliIdentity,
): MetaOutcome | null {
  const [command] = argv;
  if (command === undefined) {
    return { exitCode: 1, stdout: null, stderr: usage() };
  }
  if (HELP_ALIASES.includes(command)) {
    return { exitCode: 0, stdout: usage(), stderr: null };
  }
  if (VERSION_ALIASES.includes(command)) {
    return { exitCode: 0, stdout: identity.version, stderr: null };
  }
  if (isKnownCommand(argv)) {
    return null;
  }
  return {
    exitCode: 1,
    stdout: null,
    stderr: `Unknown command: ${unknownCommandName(argv)}\n\n${usage()}`,
  };
}

export function runnableCommands(
  text: string,
  project: { binInstalled: boolean; bundlePresent: boolean },
): string {
  if (project.binInstalled) {
    return text;
  }
  return text.replace(
    /npx gato(?![\w-])/g,
    project.bundlePresent ? "npm run gato --" : "npx --yes gato-cli@latest",
  );
}

export function kitSourceFromEnv(
  env: Record<string, string | undefined>,
): string | undefined {
  return env["GATO_SOURCE"] || undefined;
}

export function createKitDir(input: {
  kitFlag: string | null;
  distribution: CliDistribution;
  bundleDir: string;
}): string {
  if (input.kitFlag !== null) {
    return resolve(input.kitFlag);
  }
  if (input.distribution === "npm") {
    throw new Error("gato create needs --source <path to a GatoJS checkout>");
  }
  return resolve(input.bundleDir, "../..");
}

export function cliDependency(input: {
  distribution: CliDistribution;
  version: string;
  cliSource: string | null;
  cwd: string;
}): string {
  if (input.cliSource !== null) {
    return `file:${resolve(input.cwd, input.cliSource)}`;
  }
  // WHY: the version of the bundle may not be on npm yet.
  return input.distribution === "npm" ? `^${input.version}` : "*";
}
