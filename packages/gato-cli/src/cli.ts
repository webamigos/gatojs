import { resolve } from "node:path";

export type CliDistribution = "npm" | "bundle";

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
];

export function usage(distribution: CliDistribution): string {
  const name = commandPrefix(distribution);
  return [
    `Usage: ${name} <command> [options]`,
    "",
    "Commands:",
    `  ${name} create <dir> [--modules <a,b>] [--locales <codes>] [--default-locale <code>] [--title <title>] [--admin-email <email>] [--setup] [--yes] [--no-install] [--no-git] [--source <path>] [--cli-source <tarball>]`,
    `  ${name} add <module> [--source <path|url>] [--no-install]`,
    `  ${name} remove <module> [--force] [--no-install]`,
    `  ${name} list [--source <path|url>]`,
    `  ${name} update <version> [--source <path|url>] [--dry-run] [--no-install]`,
    `  ${name} generate`,
    `  ${name} new <kind> <args> [--dry-run] [--json] [--no-generate]`,
    `  ${name} new feature <name> [--icon <lucide-name>] [--no-page]`,
    `  ${name} new model <feature> <Name> [--table <name>]`,
    `  ${name} new page <feature> <path> [--query <name>]`,
    `  ${name} new query <feature> <name> [--kind list|get] [--model <Name>]`,
    `  ${name} new command <feature> <name> [--kind create|update|delete|custom] [--model <Name>] [--permission <key>] [--event <name>]`,
    `  ${name} locales [<codes>] [--default <code>]`,
    `  ${name} locales fill <code>`,
    `  ${name} doctor --files | --jobs | --agents`,
    `  ${name} eject <file> --reason "<why>"`,
    `  ${name} eject --undo <file> [--source <path|url>]`,
    `  ${name} state sync`,
    `  ${name} skills link`,
    `  ${name} help`,
    `  ${name} version`,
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
    return { exitCode: 1, stdout: null, stderr: usage(identity.distribution) };
  }
  if (HELP_ALIASES.includes(command)) {
    return { exitCode: 0, stdout: usage(identity.distribution), stderr: null };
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
    stderr: `Unknown command: ${unknownCommandName(argv)}\n\n${usage(identity.distribution)}`,
  };
}

export function commandPrefix(distribution?: CliDistribution): string {
  return distribution === "npm" ? "gato" : "npm run gato --";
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
}): string | null {
  if (input.cliSource !== null) {
    return `file:${resolve(input.cwd, input.cliSource)}`;
  }
  return input.distribution === "npm" ? `^${input.version}` : null;
}
