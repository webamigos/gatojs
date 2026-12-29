import type {
  CreateCliArgs,
  DatabaseKind,
  MailProvider,
  StorageProvider,
} from "./args.js";
import { defaultLocaleProblem, listOf, localesProblem } from "./locale-code.js";
import { mailModules } from "./mail-modules.js";
import { projectNameProblem } from "./project-name.js";
import { withRequired, type KitModule } from "./source-modules.js";
import {
  adminEmailError,
  databaseUrlError,
  envValueError,
  parsePort,
  PORT_ERROR,
  titleError,
} from "./validate.js";

export const LOCAL_MINIO_ENDPOINT = "http://localhost:9000";
export const LOCAL_MINIO_KEY = "minioadmin";
export const HTTP_URL_ERROR = "expected an http(s) URL";
export const LOCAL_MAILPIT_HOST = "127.0.0.1";
export const DEFAULT_SMTP_PORT = 587;
export const DEFAULT_REDIS_URL = "redis://localhost:6379";

export class CancelledError extends Error {
  name = "CancelledError";
}

export type Option<T extends string> = {
  value: T;
  label: string;
  hint?: string;
};

export type Prompter = {
  multiselect(input: {
    message: string;
    options: Option<string>[];
    initialValues: string[];
  }): Promise<string[]>;
  text(input: {
    message: string;
    defaultValue: string;
    placeholder?: string;
    validate?: (value: string) => string | undefined;
  }): Promise<string>;
  password(input: {
    message: string;
    validate?: (value: string) => string | undefined;
  }): Promise<string>;
  select<T extends string>(input: {
    message: string;
    options: Option<T>[];
    initialValue: T;
  }): Promise<T>;
  confirm(input: { message: string; initialValue: boolean }): Promise<boolean>;
};

export type StorageAnswer =
  | { provider: "local" }
  | {
      provider: "s3";
      endpoint: string;
      accessKeyId: string;
      secretAccessKey: string;
      localMinio: boolean;
    };

export type MailAnswer =
  | { provider: "smtp"; localMailpit: true }
  | {
      provider: "smtp";
      localMailpit: false;
      host: string;
      port: number;
      user: string | null;
      pass: string | null;
    }
  | { provider: "resend"; apiKey: string }
  | { provider: "ses"; region: string }
  | { provider: "console" };

export type DatabaseAnswer = { kind: "docker" } | { kind: "own"; url: string };

export type Answers = {
  modules: string[];
  locales: string[];
  defaultLocale: string;
  title: string;
  adminEmail: string | null;
  storage: StorageAnswer | null;
  mail: MailAnswer;
  setup: boolean;
  database: DatabaseAnswer;
  redisUrl: string | null;
};

const STORAGE = "storage";
const JOBS = "jobs";
const REDIS_URL = /^rediss?:\/\/\S+$/;
const SOURCE_LOCALE = "en";
const HTTP_URL = /^https?:\/\/\S+$/;

export function isHttpUrl(value: string): boolean {
  return HTTP_URL.test(value);
}

export function displayName(slug: string): string {
  return slug
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function orUndefined(message: string | null): string | undefined {
  return message ?? undefined;
}

export async function askProjectName(
  prompter: Prompter,
  suggested: string,
): Promise<string> {
  const nameOf = (answer: string): string => answer.trim() || suggested;
  const answer = await prompter.text({
    message: "Project name",
    defaultValue: suggested,
    placeholder: suggested,
    validate: (value) =>
      orUndefined(projectNameProblem(".", ".", nameOf(value))),
  });
  return nameOf(answer);
}

type Context = {
  args: CreateCliArgs;
  prompter: Prompter;
  ask: boolean;
  ownDatabase: boolean;
  dockerAvailable: boolean;
};

export function defaultDatabaseUrl(slug: string): string {
  return `postgresql://postgres:postgres@localhost:5432/${slug.replaceAll("-", "_")}`;
}

async function askDatabaseKind({
  args,
  prompter,
  ask,
  dockerAvailable,
}: Context): Promise<DatabaseKind> {
  if (args.database !== null) {
    return args.database;
  }
  if (!args.install || !args.docker || !ask) {
    return "docker";
  }
  return prompter.select<DatabaseKind>({
    message: "Database",
    options: [
      {
        value: "docker",
        label: "docker",
        hint: "PostgreSQL, mailpit and Redis in containers (recommended)",
      },
      { value: "own", label: "own", hint: "my own PostgreSQL, no Docker" },
    ],
    initialValue: dockerAvailable ? "docker" : "own",
  });
}

async function askDatabaseUrl(
  { args, prompter, ask }: Context,
  slug: string,
): Promise<string> {
  if (args.databaseUrl !== null) {
    return args.databaseUrl;
  }
  const fallback = defaultDatabaseUrl(slug);
  if (!ask) {
    return fallback;
  }
  const url = await prompter.text({
    message: "PostgreSQL URL",
    defaultValue: fallback,
    placeholder: fallback,
    validate: (value) =>
      value.trim() === ""
        ? undefined
        : orUndefined(databaseUrlError(value.trim())),
  });
  return url.trim() || fallback;
}

async function askDatabase(
  context: Context,
  slug: string,
): Promise<DatabaseAnswer> {
  const kind = await askDatabaseKind(context);
  if (kind === "docker") {
    return { kind: "docker" };
  }
  return { kind: "own", url: await askDatabaseUrl(context, slug) };
}

async function askRedisUrl(
  { prompter, ask, ownDatabase }: Context,
  modules: string[],
): Promise<string | null> {
  if (!ownDatabase || !ask || !modules.includes(JOBS)) {
    return null;
  }
  const url = await prompter.text({
    message: "Redis URL (the jobs worker needs Redis)",
    defaultValue: DEFAULT_REDIS_URL,
    placeholder: DEFAULT_REDIS_URL,
    validate: (value) =>
      value.trim() === "" || REDIS_URL.test(value.trim())
        ? undefined
        : "Redis URL: expected a redis:// or rediss:// URL",
  });
  return url.trim() || DEFAULT_REDIS_URL;
}

// WHY: module manifests require a non-empty name, so an empty value can never collide with a module.
const NO_MODULES = "";
const NO_MODULES_OPTION: Option<string> = {
  value: NO_MODULES,
  label: "None",
  hint: "add modules later in the project with: npx gato add <module>",
};

async function askModules(
  { args, prompter, ask }: Context,
  modules: KitModule[],
): Promise<string[]> {
  if (args.modules !== null) {
    return withRequired(args.modules, modules);
  }
  if (!ask || modules.length === 0) {
    return [];
  }
  const chosen = await prompter.multiselect({
    message: "Modules (optional: space to toggle, enter to confirm)",
    options: [
      NO_MODULES_OPTION,
      ...modules.map((module) => ({
        value: module.name,
        label: module.name,
        hint: module.description,
      })),
    ],
    initialValues: [],
  });
  return withRequired(
    chosen.filter((name) => name !== NO_MODULES),
    modules,
  );
}

function otherLocalesError(
  value: string,
  chosen: string[],
): string | undefined {
  return orUndefined(
    localesProblemIgnoringEmpty([...chosen, ...listOf(value)]),
  );
}

function localesProblemIgnoringEmpty(codes: string[]): string | null {
  return codes.length === 0 ? null : localesProblem(codes);
}

async function chooseLocales(
  { prompter }: Context,
  shippedLocales: string[],
): Promise<string[]> {
  const chosen = await prompter.multiselect({
    message: "Languages (space to toggle, enter to confirm)",
    options: shippedLocales.map((code) => ({ value: code, label: code })),
    initialValues: shippedLocales.includes(SOURCE_LOCALE)
      ? [SOURCE_LOCALE]
      : [],
  });
  const other = await prompter.text({
    message: "Other language codes (comma separated, empty = none)",
    defaultValue: "",
    validate: (value) => otherLocalesError(value, chosen),
  });
  return [...chosen, ...listOf(other)];
}

async function askLocales(
  context: Context,
  shippedLocales: string[],
): Promise<{ locales: string[]; defaultLocale: string }> {
  const { args, prompter, ask } = context;
  let locales = args.locales;
  let asked = false;
  if (locales === null) {
    asked = ask;
    locales = ask
      ? await chooseLocales(context, shippedLocales)
      : [SOURCE_LOCALE];
  }
  const problem = localesProblem(locales);
  if (problem !== null) {
    throw new Error(problem);
  }
  let defaultLocale = args.defaultLocale ?? null;
  if (defaultLocale === null && asked && locales.length > 1) {
    defaultLocale = await prompter.select({
      message: "Default language",
      options: locales.map((code) => ({ value: code, label: code })),
      initialValue: locales[0] as string,
    });
  }
  defaultLocale ??= locales[0] as string;
  const defaultProblem = defaultLocaleProblem(defaultLocale, locales);
  if (defaultProblem !== null) {
    throw new Error(defaultProblem);
  }
  return { locales, defaultLocale };
}

async function askTitle(
  { args, prompter, ask }: Context,
  slug: string,
): Promise<string> {
  if (args.title !== null) {
    return args.title;
  }
  if (!ask) {
    return displayName(slug);
  }
  const title = await prompter.text({
    message: "Display name",
    defaultValue: displayName(slug),
    placeholder: displayName(slug),
    validate: (value) => orUndefined(titleError(value)),
  });
  return title.trim() || displayName(slug);
}

async function askAdminEmail({
  args,
  prompter,
  ask,
}: Context): Promise<string | null> {
  if (args.adminEmail !== null) {
    return args.adminEmail;
  }
  if (!ask) {
    return null;
  }
  const email = (
    await prompter.text({
      message: "First admin's email (empty to skip)",
      defaultValue: "",
      validate: (value) =>
        value.trim() === ""
          ? undefined
          : orUndefined(adminEmailError(value.trim())),
    })
  ).trim();
  return email === "" ? null : email;
}

async function askEndpoint({ args, prompter, ask }: Context): Promise<string> {
  if (args.s3Endpoint !== null) {
    return args.s3Endpoint;
  }
  if (!ask) {
    return LOCAL_MINIO_ENDPOINT;
  }
  const endpoint = await prompter.text({
    message: `S3 endpoint (${LOCAL_MINIO_ENDPOINT} = local MinIO started with Docker)`,
    defaultValue: LOCAL_MINIO_ENDPOINT,
    placeholder: LOCAL_MINIO_ENDPOINT,
    validate: (value) =>
      value.trim() === "" || isHttpUrl(value.trim())
        ? undefined
        : `S3 endpoint: ${HTTP_URL_ERROR}`,
  });
  return endpoint.trim() || LOCAL_MINIO_ENDPOINT;
}

async function askS3(context: Context): Promise<StorageAnswer> {
  const { args, prompter } = context;
  const endpoint = await askEndpoint(context);
  const localMinio = endpoint === LOCAL_MINIO_ENDPOINT;
  let accessKeyId = args.s3AccessKeyId;
  let secretAccessKey = args.s3SecretAccessKey;
  if (localMinio) {
    accessKeyId ??= LOCAL_MINIO_KEY;
    secretAccessKey ??= LOCAL_MINIO_KEY;
  }
  accessKeyId ??= await prompter.text({
    message: "S3 access key id",
    defaultValue: "",
    validate: (value) => orUndefined(envValueError("S3 access key id", value)),
  });
  secretAccessKey ??= await prompter.password({
    message: "S3 secret access key",
    validate: (value) =>
      orUndefined(envValueError("S3 secret access key", value)),
  });
  return { provider: "s3", endpoint, accessKeyId, secretAccessKey, localMinio };
}

async function askStorage(
  context: Context,
  modules: string[],
): Promise<StorageAnswer | null> {
  if (!modules.includes(STORAGE)) {
    return null;
  }
  const { args, prompter, ask } = context;
  let provider = args.storage;
  if (provider === null) {
    provider = ask
      ? await prompter.select<StorageProvider>({
          message: "File storage",
          options: [
            {
              value: "local",
              label: "local",
              hint: "files on the server's disk",
            },
            {
              value: "s3",
              label: "s3",
              hint: "S3-compatible storage: local MinIO, AWS, R2, …",
            },
          ],
          initialValue: "local",
        })
      : "local";
  }
  return provider === "s3" ? askS3(context) : { provider: "local" };
}

function optionalEnvValue(label: string, value: string): string | undefined {
  return value.trim() === ""
    ? undefined
    : orUndefined(envValueError(label, value.trim()));
}

async function askMailProvider({
  args,
  prompter,
  ask,
  ownDatabase,
}: Context): Promise<MailProvider> {
  if (args.mailProvider !== null) {
    return args.mailProvider;
  }
  const fallback: MailProvider = ownDatabase ? "console" : "smtp";
  if (!ask) {
    return fallback;
  }
  return prompter.select<MailProvider>({
    message: "How should the app send mail?",
    options: [
      {
        value: "smtp",
        label: "smtp",
        hint: "local mailpit in development, or your own relay",
      },
      { value: "resend", label: "resend", hint: "Resend API key" },
      {
        value: "ses",
        label: "ses",
        hint: "Amazon SES over the AWS API, IAM role or AWS keys",
      },
      {
        value: "console",
        label: "console",
        hint: "send nothing, log emails to the console",
      },
    ],
    initialValue: fallback,
  });
}

function smtpHostMessage(ownDatabase: boolean): string {
  return ownDatabase
    ? "SMTP host"
    : `SMTP host (${LOCAL_MAILPIT_HOST} = local mailpit started with Docker)`;
}

async function askSmtpHost({
  args,
  prompter,
  ask,
  ownDatabase,
}: Context): Promise<string> {
  if (args.smtpHost !== null) {
    return args.smtpHost;
  }
  if (!ask && ownDatabase) {
    throw new Error(
      "--mail-provider smtp with --database own needs --smtp-host",
    );
  }
  if (!ask) {
    return LOCAL_MAILPIT_HOST;
  }
  const host = await prompter.text({
    message: smtpHostMessage(ownDatabase),
    defaultValue: LOCAL_MAILPIT_HOST,
    placeholder: LOCAL_MAILPIT_HOST,
    validate: (value) => optionalEnvValue("SMTP host", value),
  });
  return host.trim() || LOCAL_MAILPIT_HOST;
}

async function askSmtpPort({ args, prompter, ask }: Context): Promise<number> {
  if (args.smtpPort !== null) {
    return args.smtpPort;
  }
  if (!ask) {
    return DEFAULT_SMTP_PORT;
  }
  const port = await prompter.text({
    message: "SMTP port",
    defaultValue: String(DEFAULT_SMTP_PORT),
    placeholder: String(DEFAULT_SMTP_PORT),
    validate: (value) =>
      value.trim() === "" || parsePort(value.trim()) !== null
        ? undefined
        : `SMTP port: ${PORT_ERROR}`,
  });
  return parsePort(port.trim()) ?? DEFAULT_SMTP_PORT;
}

async function askSmtpUser({
  args,
  prompter,
  ask,
}: Context): Promise<string | null> {
  if (args.smtpUser !== null) {
    return args.smtpUser;
  }
  if (!ask) {
    return null;
  }
  const user = (
    await prompter.text({
      message: "SMTP user (empty = no authentication)",
      defaultValue: "",
      validate: (value) => optionalEnvValue("SMTP user", value),
    })
  ).trim();
  return user === "" ? null : user;
}

async function askSmtp(context: Context): Promise<MailAnswer> {
  const host = await askSmtpHost(context);
  if (host === LOCAL_MAILPIT_HOST && !context.ownDatabase) {
    return { provider: "smtp", localMailpit: true };
  }
  const port = await askSmtpPort(context);
  const user = await askSmtpUser(context);
  const pass =
    user === null
      ? null
      : (context.args.smtpPass ??
        (await context.prompter.password({
          message: "SMTP password",
          validate: (value) =>
            orUndefined(envValueError("SMTP password", value)),
        })));
  return { provider: "smtp", localMailpit: false, host, port, user, pass };
}

const DEFAULT_SES_REGION = "us-east-1";

async function askSes(context: Context): Promise<MailAnswer> {
  if (context.args.sesRegion !== null) {
    return { provider: "ses", region: context.args.sesRegion };
  }
  const region = await context.prompter.text({
    message: "SES region",
    defaultValue: DEFAULT_SES_REGION,
    placeholder: DEFAULT_SES_REGION,
    validate: (value) => optionalEnvValue("SES region", value),
  });
  return { provider: "ses", region: region.trim() || DEFAULT_SES_REGION };
}

async function askMail(context: Context): Promise<MailAnswer> {
  const provider = await askMailProvider(context);
  if (provider === "console") {
    return { provider: "console" };
  }
  if (provider === "smtp") {
    return askSmtp(context);
  }
  if (provider === "ses") {
    return askSes(context);
  }
  const apiKey =
    context.args.resendApiKey ??
    (await context.prompter.password({
      message: "Resend API key",
      validate: (value) => orUndefined(envValueError("Resend API key", value)),
    }));
  return { provider: "resend", apiKey };
}

async function askOwnDatabaseSetup({
  args,
  prompter,
  ask,
}: Context): Promise<boolean> {
  if (!args.install) {
    return false;
  }
  if (args.setup || !ask) {
    return true;
  }
  return prompter.confirm({
    message: "Run migrations and create the admin now?",
    initialValue: true,
  });
}

async function askSetup(context: Context): Promise<boolean> {
  if (context.ownDatabase) {
    return askOwnDatabaseSetup(context);
  }
  const { args, prompter, ask, dockerAvailable } = context;
  if (!args.install || !args.docker) {
    return false;
  }
  if (args.setup) {
    return true;
  }
  if (!ask) {
    return dockerAvailable;
  }
  return prompter.confirm({
    message:
      "Start the database with Docker, run migrations and create the admin now?",
    initialValue: dockerAvailable,
  });
}

export async function collectAnswers(input: {
  args: CreateCliArgs;
  slug: string;
  modules: KitModule[];
  shippedLocales: string[];
  prompter: Prompter;
  dockerAvailable: boolean;
}): Promise<Answers> {
  const base: Context = {
    args: input.args,
    prompter: input.prompter,
    ask: !input.args.yes,
    ownDatabase: false,
    dockerAvailable: input.dockerAvailable,
  };
  const modules = await askModules(base, input.modules);
  const { locales, defaultLocale } = await askLocales(
    base,
    input.shippedLocales,
  );
  const title = await askTitle(base, input.slug);
  const adminEmail = await askAdminEmail(base);
  const storage = await askStorage(base, modules);
  const database = await askDatabase(base, input.slug);
  const context: Context = { ...base, ownDatabase: database.kind === "own" };
  const mail = await askMail(context);
  const redisUrl = await askRedisUrl(context, modules);
  const setup = await askSetup(context);
  return {
    modules: [
      ...modules,
      ...mailModules(
        mail,
        input.modules.map((module) => module.name),
      ).filter((name) => !modules.includes(name)),
    ],
    locales,
    defaultLocale,
    title,
    adminEmail,
    storage,
    mail,
    setup,
    database,
    redisUrl,
  };
}
