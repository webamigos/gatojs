import { parseArgs } from "node:util";
import {
  defaultLocaleProblem,
  listOf,
  localeCodeProblem,
  localesProblem,
} from "./locale-code.js";
import { isHttpUrl, LOCAL_MINIO_ENDPOINT } from "./questions.js";
import {
  adminEmailProblem,
  databaseUrlError,
  envValueError,
  parsePort,
  PORT_ERROR,
  titleProblem,
} from "./validate.js";

export { LOCALE_CODE, localeCodeProblem } from "./locale-code.js";

export type StorageProvider = "local" | "s3";

export type MailProvider = "smtp" | "resend" | "ses" | "console";

export type DatabaseKind = "docker" | "own";

export type CreateCliArgs = {
  kind: "create";
  target: string | null;
  gatoVersion: string | null;
  source: string | null;
  modules: string[] | null;
  locales: string[] | null;
  defaultLocale: string | null;
  title: string | null;
  name: string | null;
  adminEmail: string | null;
  yes: boolean;
  setup: boolean;
  install: boolean;
  docker: boolean;
  git: boolean;
  cliSource: string | null;
  storage: StorageProvider | null;
  s3Endpoint: string | null;
  s3AccessKeyId: string | null;
  s3SecretAccessKey: string | null;
  mailProvider: MailProvider | null;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  smtpPass: string | null;
  resendApiKey: string | null;
  sesRegion: string | null;
  database: DatabaseKind | null;
  databaseUrl: string | null;
};

export type CliArgs = { kind: "help" } | { kind: "version" } | CreateCliArgs;

export const USAGE = [
  "Usage: create-gato-app <dir> [options]",
  "",
  "Creates a GatoJS project: checks Node, downloads GatoJS, asks a few questions, assembles the project",
  "with gato-cli, writes .env (secrets, COMPOSE_PROJECT_NAME), starts Docker, installs, migrates and commits.",
  "Without <dir> it asks for the project directory (default my-gato-app); --yes and runs without a terminal need <dir>.",
  "",
  "Answers (asked when missing, defaults with --yes):",
  '  --modules <a,b|none>         GatoJS modules besides the core ("none" or "" = core only)',
  "                               list: https://docs.gatojs.com/modules/overview",
  "  --locales <codes>            app locales, e.g. en,pl,de (default: en)",
  "  --default-locale <code>      default locale (default: the first of --locales)",
  "  --title <text>               display name",
  "  --name <slug>                project name when it differs from the folder (package.json, Docker, database)",
  "  --admin-email <email>        first admin's email",
  "  --storage <local|s3>         file storage when a module that stores files is chosen",
  "  --s3-endpoint <url>          S3 endpoint (default http://localhost:9000, local MinIO)",
  "  --s3-access-key-id <id>      S3 access key id",
  "  --s3-secret-access-key <key> S3 secret access key",
  "  --mail-provider <smtp|resend|ses|console>",
  "                               how the app sends mail (default smtp: local mailpit)",
  "  --smtp-host <host>           SMTP relay host (default 127.0.0.1, local mailpit)",
  "  --smtp-port <port>           SMTP relay port (default 587)",
  "  --smtp-user <user>           SMTP user (none = no authentication)",
  "  --smtp-pass <pass>           SMTP password",
  "  --resend-api-key <key>       Resend API key",
  "  --ses-region <region>        Amazon SES region (with --mail-provider ses)",
  "  --database <docker|own>      PostgreSQL, mailpit and Redis in Docker (default), or your own",
  "                               PostgreSQL without Docker (mail defaults to console)",
  "  --database-url <url>         your PostgreSQL URL (implies --database own; default",
  "                               postgresql://postgres:postgres@localhost:5432/<project_name>)",
  "",
  "Steps:",
  "  --yes                        accept defaults, ask nothing",
  "  --setup                      start Docker (unless --database own), migrate and create the admin",
  "                               without asking",
  "  --skip-docker                you start Docker later: no migrate and no admin:create now",
  "                               (unless --database own); the next steps begin with",
  "                               docker compose up -d --wait",
  "  --skip-install               write files and the lockfile only: no node_modules, Docker or first commit;",
  "                               an unsupported Node only warns (alias --no-install)",
  "  --no-git                     no git init and no first commit",
  "",
  "Ports: set DB_PORT, REDIS_PORT, MAILPIT_UI_PORT, MAILPIT_SMTP_PORT or PORT in the shell; they are saved in .env.",
  "",
  "GatoJS source:",
  "  --gato-version <x.y.z>       GatoJS version (tag v<x.y.z>); default: the latest release,",
  "                               else the highest v<x.y.z> tag",
  "  --source <path>              use a local GatoJS checkout instead of downloading one",
  "  --cli-source <tarball>       the project's gato-cli from a packed tarball (CI)",
  "",
  "  -h, --help                   print this help",
  "  -v, --version                print the create-gato-app version",
  "",
  "Optional: if GitHub rate-limits you, set GITHUB_TOKEN or GH_TOKEN, or run gh auth login.",
].join("\n");

const GATO_VERSION_PATTERN =
  /^v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;
const MISSING_VALUE_MESSAGES: Record<string, string> = {
  "--gato-version": "--gato-version needs a value, e.g. --gato-version 0.1.0",
  "--kit-version": "--gato-version needs a value, e.g. --gato-version 0.1.0",
  "--source": "--source needs a path",
  "--kit": "--source needs a path",
};
const SINGLE_USE_OPTIONS = [
  { name: "source", aliases: ["kit"] },
  { name: "gato-version", aliases: ["kit-version"] },
];
const DEPRECATED_ALIASES = [
  { alias: "kit", replacement: "source" },
  { alias: "kit-version", replacement: "gato-version" },
];
const S3_FLAGS = [
  "s3-endpoint",
  "s3-access-key-id",
  "s3-secret-access-key",
] as const;
const SMTP_FLAGS = [
  "smtp-host",
  "smtp-port",
  "smtp-user",
  "smtp-pass",
] as const;
const MAIL_PROVIDERS: readonly string[] = ["smtp", "resend", "ses", "console"];
const NO_MODULES = "none";

const OPTIONS = {
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
  modules: { type: "string" },
  locales: { type: "string" },
  "default-locale": { type: "string" },
  title: { type: "string" },
  name: { type: "string" },
  "admin-email": { type: "string" },
  storage: { type: "string" },
  "s3-endpoint": { type: "string" },
  "s3-access-key-id": { type: "string" },
  "s3-secret-access-key": { type: "string" },
  "mail-provider": { type: "string" },
  "smtp-host": { type: "string" },
  "smtp-port": { type: "string" },
  "smtp-user": { type: "string" },
  "smtp-pass": { type: "string" },
  "resend-api-key": { type: "string" },
  "ses-region": { type: "string" },
  database: { type: "string" },
  "database-url": { type: "string" },
  yes: { type: "boolean" },
  setup: { type: "boolean" },
  "skip-docker": { type: "boolean" },
  "skip-install": { type: "boolean" },
  "no-install": { type: "boolean" },
  "no-git": { type: "boolean" },
  "gato-version": { type: "string" },
  source: { type: "string" },
  "kit-version": { type: "string" },
  kit: { type: "string" },
  "cli-source": { type: "string" },
} as const;

type Values = ReturnType<typeof parseOptions>["values"];

function optionNameOf(message: string): string {
  const match = /'(-[^' ]+)/.exec(message);
  return match ? (match[1] as string) : message;
}

function missingValue(flag: string): string {
  return MISSING_VALUE_MESSAGES[flag] ?? `${flag} needs a value`;
}

function parseOptions(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      options: OPTIONS,
      allowPositionals: true,
      strict: true,
      tokens: true,
    });
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error)) {
      throw error;
    }
    const option = optionNameOf(error.message);
    if (error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
      throw new Error(
        `Unknown option: ${option}. Run create-gato-app --help for the list of options.`,
        { cause: error },
      );
    }
    if (error.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE") {
      const takesValue = Object.entries(OPTIONS).some(
        ([name, config]) => `--${name}` === option && config.type === "string",
      );
      throw new Error(
        takesValue ? missingValue(option) : `${option} does not take a value`,
        { cause: error },
      );
    }
    throw error;
  }
}

function parseLocales(value: string): string[] {
  const locales = listOf(value);
  const problem = localesProblem(locales);
  if (problem !== null) {
    throw new Error(problem);
  }
  return locales;
}

function parseDefaultLocale(
  value: string | undefined,
  locales: string[] | null,
): string | null {
  const code = nonEmpty(value, "--default-locale");
  if (code === null) {
    return null;
  }
  const problem =
    localeCodeProblem(code) ??
    (locales === null ? null : defaultLocaleProblem(code, locales));
  if (problem !== null) {
    throw new Error(problem);
  }
  return code;
}

function nonEmpty(value: string | undefined, flag: string): string | null {
  if (value === undefined) {
    return null;
  }
  if (value === "") {
    throw new Error(missingValue(flag));
  }
  return value;
}

function parseGatoVersion(value: string | undefined): string | null {
  const text = nonEmpty(value, "--gato-version");
  if (text === null) {
    return null;
  }
  const match = GATO_VERSION_PATTERN.exec(text);
  if (!match) {
    throw new Error(`--gato-version: expected x.y.z, got "${text}"`);
  }
  return match[1] as string;
}

function checked(
  value: string | undefined,
  flag: string,
  error: (value: string) => string | null,
): string | null {
  if (value === undefined) {
    return null;
  }
  const message = error(value);
  if (message !== null) {
    throw new Error(`${flag}: ${message}`);
  }
  return value;
}

function parseTitle(value: string | undefined): string | null {
  return checked(value, "--title", titleProblem)?.trim() ?? null;
}

function parseModules(value: string | undefined): string[] | null {
  if (value === undefined) {
    return null;
  }
  return value.trim().toLowerCase() === NO_MODULES ? [] : listOf(value);
}

function parseStorage(
  values: Values,
): Pick<
  CreateCliArgs,
  "storage" | "s3Endpoint" | "s3AccessKeyId" | "s3SecretAccessKey"
> {
  const storage = values.storage;
  if (storage !== undefined && storage !== "local" && storage !== "s3") {
    throw new Error("--storage: use local or s3");
  }
  for (const flag of S3_FLAGS) {
    if (values[flag] !== undefined && storage !== "s3") {
      throw new Error(`--${flag} needs --storage s3`);
    }
  }
  const endpoint = values["s3-endpoint"];
  if (endpoint !== undefined && !isHttpUrl(endpoint)) {
    throw new Error("--s3-endpoint: expected an http(s) URL");
  }
  return {
    storage: storage ?? null,
    s3Endpoint: endpoint ?? null,
    s3AccessKeyId: checked(
      values["s3-access-key-id"],
      "--s3-access-key-id",
      (value) => envValueError("S3 access key id", value),
    ),
    s3SecretAccessKey: checked(
      values["s3-secret-access-key"],
      "--s3-secret-access-key",
      (value) => envValueError("S3 secret access key", value),
    ),
  };
}

function isMailProvider(value: string): value is MailProvider {
  return MAIL_PROVIDERS.includes(value);
}

function envValue(
  values: Values,
  flag: (typeof SMTP_FLAGS)[number] | "resend-api-key" | "ses-region",
  label: string,
): string | null {
  return checked(values[flag], `--${flag}`, (value) =>
    envValueError(label, value),
  );
}

function parseSmtpPort(value: string | undefined): number | null {
  if (value === undefined) {
    return null;
  }
  const port = parsePort(value);
  if (port === null) {
    throw new Error(`--smtp-port: ${PORT_ERROR}`);
  }
  return port;
}

function parseMail(
  values: Values,
): Pick<
  CreateCliArgs,
  | "mailProvider"
  | "smtpHost"
  | "smtpPort"
  | "smtpUser"
  | "smtpPass"
  | "resendApiKey"
  | "sesRegion"
> {
  const provider = values["mail-provider"];
  if (provider !== undefined && !isMailProvider(provider)) {
    throw new Error("--mail-provider: use smtp, resend, ses or console");
  }
  for (const flag of SMTP_FLAGS) {
    if (values[flag] !== undefined && provider !== "smtp") {
      throw new Error(`--${flag} needs --mail-provider smtp`);
    }
  }
  if (values["resend-api-key"] !== undefined && provider !== "resend") {
    throw new Error("--resend-api-key needs --mail-provider resend");
  }
  if (values["ses-region"] !== undefined && provider !== "ses") {
    throw new Error("--ses-region needs --mail-provider ses");
  }
  if (values["ses-region"] === "") {
    throw new Error(missingValue("--ses-region"));
  }
  return {
    mailProvider: provider ?? null,
    smtpHost: envValue(values, "smtp-host", "SMTP host"),
    smtpPort: parseSmtpPort(values["smtp-port"]),
    smtpUser: envValue(values, "smtp-user", "SMTP user"),
    smtpPass: envValue(values, "smtp-pass", "SMTP password"),
    resendApiKey: envValue(values, "resend-api-key", "Resend API key"),
    sesRegion: envValue(values, "ses-region", "SES region"),
  };
}

function isDatabaseKind(value: string): value is DatabaseKind {
  return value === "docker" || value === "own";
}

function parseDatabase(
  values: Values,
): Pick<CreateCliArgs, "database" | "databaseUrl"> {
  const database = values.database;
  if (database !== undefined && !isDatabaseKind(database)) {
    throw new Error("--database: use docker or own");
  }
  const url = values["database-url"];
  if (url !== undefined && database === "docker") {
    throw new Error("--database-url needs --database own");
  }
  const databaseUrl = checked(url, "--database-url", databaseUrlError);
  return {
    database: database ?? (databaseUrl === null ? null : "own"),
    databaseUrl,
  };
}

function assertSetupPossible(
  args: Pick<CreateCliArgs, "setup" | "install" | "docker" | "database">,
): void {
  if (!args.setup) {
    return;
  }
  if (args.database === "own" && !args.install) {
    throw new Error("--setup needs npm install; drop --skip-install");
  }
  if (args.database !== "own" && !args.docker) {
    throw new Error(
      "--setup needs npm install and Docker; drop --skip-install/--skip-docker",
    );
  }
}

function assertMailCredentials(args: CreateCliArgs): void {
  if (!args.yes) {
    return;
  }
  if (args.mailProvider === "resend" && args.resendApiKey === null) {
    throw new Error(
      "--mail-provider resend needs --resend-api-key (or drop --yes to be asked)",
    );
  }
  if (args.mailProvider === "ses" && args.sesRegion === null) {
    throw new Error(
      "--mail-provider ses needs --ses-region (or drop --yes to be asked)",
    );
  }
  if (args.smtpUser !== null && args.smtpPass === null) {
    throw new Error(
      "--smtp-user needs --smtp-pass (or drop --yes to be asked)",
    );
  }
}

function assertExternalS3Keys(args: CreateCliArgs): void {
  const external =
    args.s3Endpoint !== null && args.s3Endpoint !== LOCAL_MINIO_ENDPOINT;
  if (
    args.yes &&
    external &&
    (args.s3AccessKeyId === null || args.s3SecretAccessKey === null)
  ) {
    throw new Error(
      "--storage s3 with --s3-endpoint needs --s3-access-key-id and --s3-secret-access-key (or drop --yes to be asked)",
    );
  }
}

export function parseCliArgs(argv: string[]): CliArgs {
  if (argv.includes("--help") || argv.includes("-h")) {
    return { kind: "help" };
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    return { kind: "version" };
  }
  const { values, positionals, tokens } = parseOptions(argv);
  for (const { name, aliases } of SINGLE_USE_OPTIONS) {
    const uses = tokens.filter(
      (token) =>
        token.kind === "option" &&
        (token.name === name || aliases.includes(token.name)),
    );
    if (uses.length > 1) {
      throw new Error(`--${name} given more than once`);
    }
  }
  for (const { alias, replacement } of DEPRECATED_ALIASES) {
    if (
      tokens.some((token) => token.kind === "option" && token.name === alias)
    ) {
      process.stderr.write(`--${alias} is deprecated; use --${replacement}\n`);
    }
  }
  const [target, unexpected] = positionals;
  if (unexpected !== undefined) {
    throw new Error(`Unexpected argument: ${unexpected}`);
  }
  const gatoVersion = parseGatoVersion(
    values["gato-version"] ?? values["kit-version"],
  );
  const source = nonEmpty(values.source ?? values.kit, "--source");
  if (gatoVersion !== null && source !== null) {
    throw new Error("--source and --gato-version cannot be used together");
  }
  const install = !(values["skip-install"] || values["no-install"]);
  const docker = install && !values["skip-docker"];
  const setup = values.setup ?? false;
  const database = parseDatabase(values);
  assertSetupPossible({ setup, install, docker, ...database });
  const locales =
    values.locales === undefined ? null : parseLocales(values.locales);
  const args: CreateCliArgs = {
    kind: "create",
    target: target || null,
    gatoVersion,
    source,
    modules: parseModules(values.modules),
    locales,
    defaultLocale: parseDefaultLocale(values["default-locale"], locales),
    title: parseTitle(values.title),
    name: nonEmpty(values.name, "--name"),
    adminEmail: checked(
      values["admin-email"],
      "--admin-email",
      adminEmailProblem,
    ),
    yes: values.yes ?? false,
    setup,
    install,
    docker,
    git: !values["no-git"],
    cliSource: nonEmpty(values["cli-source"], "--cli-source"),
    ...parseStorage(values),
    ...parseMail(values),
    ...database,
  };
  assertExternalS3Keys(args);
  assertMailCredentials(args);
  return args;
}
