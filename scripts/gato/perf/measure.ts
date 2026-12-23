/* eslint-disable no-console -- a command-line script: the console is its output */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { Client } from "pg";
import { assertPerfDatabase, databaseLabel } from "./database-name";
import {
  kilobytes,
  pagesTable,
  percentile,
  type PageMeasurement,
} from "./report";
import { PERF_ADMIN_EMAIL, PERF_MANAGER_EMAIL } from "./seed";
import { withoutSessionCache } from "./session-cookie";
import { countStatements } from "./sql-statements";

const run = promisify(execFile);

const DEFAULT_RUNS = "20";
const REQUEST_TIMEOUT_MS = 120_000;
const SESSION_CACHE_REFRESH_MS = 120_000;
const SETTLE_MS = 100;
const RECONNECT_MS = 500;
const LOG_WAIT_MS = 15_000;
const LOG_POLL_MS = 250;
const LOG_MAX_BYTES = 400 * 1024 * 1024;

const LOG_SETTINGS = {
  log_min_duration_statement: "0",
  log_statement: "none",
  log_duration: "off",
  log_parameter_max_length: "0",
};

interface Page {
  name: string;
  path: string;
  email: string;
}

const PAGES: Page[] = [
  { name: "Dashboard", path: "/dashboard", email: PERF_ADMIN_EMAIL },
  {
    name: "Organization settings",
    path: "/organization",
    email: PERF_ADMIN_EMAIL,
  },
  { name: "Users (admin)", path: "/users", email: PERF_ADMIN_EMAIL },
  {
    name: "Members (organization admin)",
    path: "/users",
    email: PERF_MANAGER_EMAIL,
  },
  { name: "Audit log", path: "/audit-log", email: PERF_ADMIN_EMAIL },
  { name: "API keys", path: "/api-keys", email: PERF_ADMIN_EMAIL },
  { name: "Webhooks list", path: "/webhooks", email: PERF_ADMIN_EMAIL },
  { name: "Admin jobs", path: "/admin/jobs", email: PERF_ADMIN_EMAIL },
  { name: "Account", path: "/account", email: PERF_ADMIN_EMAIL },
];

interface MeasureOptions {
  appUrl: string;
  databaseUrl: string;
  adminPassword: string;
  nextDir: string;
  readLog: LogReader;
  runs: number;
  pages: Page[];
  signal: AbortSignal;
}

type LogReader = (since: Date) => Promise<string>;

interface PageResponse {
  status: number;
  html: Buffer;
  ttfbMs: number;
}

interface FirstLoad {
  page: string;
  scripts: number;
  gzipBytes: number;
}

interface MeasuredPage {
  measurement: PageMeasurement;
  firstLoad: FirstLoad;
  notes: string[];
}

function containerLog(container: string): LogReader {
  return async (since) => {
    const { stderr } = await run(
      "docker",
      ["logs", "--since", since.toISOString(), container],
      { maxBuffer: LOG_MAX_BYTES },
    );
    return stderr;
  };
}

function fileLog(file: string): LogReader {
  const start = statSync(file).size;
  return async () => readFileSync(file).subarray(start).toString("utf8");
}

async function connect(databaseUrl: string): Promise<Client> {
  const client = new Client({ connectionString: databaseUrl });
  // WHY: without a listener a lost connection ends the process before the settings are restored.
  client.on("error", () => console.error("The database connection was lost"));
  try {
    await client.connect();
  } catch (error) {
    const code = (error as { code?: string }).code ?? "unknown error";
    throw new Error(
      `Could not connect to ${databaseLabel(databaseUrl)} (${code})`,
    );
  }
  return client;
}

async function silenceOwnQueries(client: Client): Promise<void> {
  await client.query("SET log_min_duration_statement = -1");
  await client.query("SET log_statement = 'none'");
  await client.query("SET log_duration = off");
}

async function reconnectApp(client: Client): Promise<void> {
  // WHY: a database setting works only for new connections, and the app keeps a pool of old ones.
  await client.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
     WHERE datname = current_database() AND pid <> pg_backend_pid()
       AND backend_type = 'client backend'`,
  );
  await delay(RECONNECT_MS);
}

async function databaseSettings(client: Client): Promise<Map<string, string>> {
  const { rows } = await client.query<{ setting: string }>(
    `SELECT unnest(setconfig) AS setting FROM pg_db_role_setting
     WHERE setrole = 0
       AND setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database())`,
  );
  return new Map(
    rows.map(({ setting }) => {
      const separator = setting.indexOf("=");
      return [setting.slice(0, separator), setting.slice(separator + 1)];
    }),
  );
}

async function changeDatabaseSettings(
  client: Client,
  settings: ReadonlyMap<string, string>,
): Promise<void> {
  const { rows } = await client.query<{ name: string }>(
    "SELECT current_database() AS name",
  );
  const database = client.escapeIdentifier(rows[0]?.name ?? "");
  const changes = Object.keys(LOG_SETTINGS).map((name) => {
    const value = settings.get(name);
    return value === undefined
      ? `ALTER DATABASE ${database} RESET ${name}`
      : `ALTER DATABASE ${database} SET ${name} TO ${client.escapeLiteral(value)}`;
  });
  await client.query(changes.join("; "));
}

async function restoreLogging(
  databaseUrl: string,
  before: ReadonlyMap<string, string>,
): Promise<void> {
  try {
    const client = await connect(databaseUrl);
    try {
      await silenceOwnQueries(client);
      await changeDatabaseSettings(client, before);
      await reconnectApp(client);
    } finally {
      await client.end();
    }
  } catch {
    const names = Object.keys(LOG_SETTINGS).join(", ");
    throw new Error(
      `Statement logging is still on for ${databaseLabel(databaseUrl)}. Run ALTER DATABASE ... RESET for: ${names}`,
    );
  }
}

async function withStatementLog<T>(
  databaseUrl: string,
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const client = await connect(databaseUrl);
  let settingsToRestore: ReadonlyMap<string, string> | undefined;
  try {
    await silenceOwnQueries(client);
    const before = await databaseSettings(client);
    await changeDatabaseSettings(client, new Map(Object.entries(LOG_SETTINGS)));
    settingsToRestore = before;
    await reconnectApp(client);
    return await work(client);
  } finally {
    await client.end();
    if (settingsToRestore !== undefined) {
      // WHY: a new connection, because the first one can be the reason for the error.
      await restoreLogging(databaseUrl, settingsToRestore);
    }
  }
}

async function writeMark(client: Client): Promise<string> {
  const mark = `gato-perf-${randomUUID()}`;
  await client.query(`DO $$ BEGIN RAISE LOG '${mark}'; END $$`);
  return mark;
}

async function databaseTime(client: Client): Promise<Date> {
  const { rows } = await client.query<{ now: Date }>(
    "SELECT now() - interval '1 second' AS now",
  );
  return rows[0]?.now ?? new Date(0);
}

async function readLogUntil(
  readLog: LogReader,
  since: Date,
  lastMark: string,
): Promise<string> {
  const deadline = Date.now() + LOG_WAIT_MS;
  while (Date.now() < deadline) {
    const log = await readLog(since);
    if (log.includes(`LOG:  ${lastMark}\n`)) {
      return log;
    }
    await delay(LOG_POLL_MS);
  }
  throw new Error(
    "The measurement marks are not in the Postgres log. Is it the log of the server with this database?",
  );
}

function logBetween(log: string, startMark: string, endMark: string): string {
  const start = log.indexOf(`LOG:  ${startMark}\n`);
  const end = log.indexOf(`LOG:  ${endMark}\n`);
  if (start === -1 || end === -1) {
    throw new Error("A part of the Postgres log is missing");
  }
  return log.slice(start, end);
}

class AppSession {
  private readonly cookies = new Map<string, string>();
  private cachedAt = 0;

  constructor(
    private readonly origin: string,
    private readonly signal: AbortSignal,
  ) {}

  private async request(
    pathname: string,
    init: RequestInit = {},
  ): Promise<Response> {
    try {
      return await fetch(new URL(pathname, this.origin), {
        ...init,
        redirect: "manual",
        signal: AbortSignal.any([
          this.signal,
          AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ]),
      });
    } catch (error) {
      this.signal.throwIfAborted();
      throw new Error(`${this.origin}${pathname} did not answer`, {
        cause: error,
      });
    }
  }

  private keepCookies(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split("; ");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      if (attributes.some((value) => value.toLowerCase() === "max-age=0")) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, pair.slice(separator + 1));
      }
    }
    this.cachedAt = Date.now();
  }

  private cookieHeader(): string {
    return [...this.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");
  }

  async signIn(email: string, password: string): Promise<void> {
    const response = await this.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: this.origin },
      body: JSON.stringify({ email, password }),
    });
    await response.arrayBuffer();
    if (!response.ok) {
      throw new Error(
        `Sign-in as ${email} answered ${response.status}. 401: run the seed with the same PERF_ADMIN_PASSWORD. 403: APP_URL must match --app-url. 429: wait 10 seconds.`,
      );
    }
    this.keepCookies(response);
  }

  async keepCacheFresh(): Promise<void> {
    if (Date.now() - this.cachedAt < SESSION_CACHE_REFRESH_MS) {
      return;
    }
    const response = await this.request("/api/auth/get-session", {
      headers: { cookie: withoutSessionCache(this.cookieHeader()) },
    });
    await response.arrayBuffer();
    if (!response.ok) {
      throw new Error(`The session refresh answered ${response.status}`);
    }
    this.keepCookies(response);
  }

  async open(pathname: string, cache: "fresh" | "expired") {
    const cookie = this.cookieHeader();
    const startedAt = performance.now();
    const response = await this.request(pathname, {
      headers: {
        accept: "text/html",
        "accept-encoding": "identity",
        cookie: cache === "fresh" ? cookie : withoutSessionCache(cookie),
      },
    });
    const ttfbMs = performance.now() - startedAt;
    const html = Buffer.from(await response.arrayBuffer());
    return { status: response.status, html, ttfbMs } satisfies PageResponse;
  }
}

function assertOpened(page: Page, response: PageResponse): void {
  if (response.status !== 200) {
    throw new Error(`${page.name} (${page.path}) answered ${response.status}`);
  }
}

function firstLoadScripts(html: string): string[] {
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => !/\snomodule\b/i.test(tag))
    .map((tag) => /\ssrc="[^"]*\/_next\/static\/([^"?]+\.js)/.exec(tag)?.[1])
    .filter((file) => file !== undefined);
  return [...new Set(scripts)];
}

function measureFirstLoad(page: Page, html: Buffer, nextDir: string) {
  const files = firstLoadScripts(html.toString("utf8"));
  const sizes = files.map(
    (file) =>
      gzipSync(
        readFileSync(path.join(nextDir, "static", decodeURIComponent(file))),
      ).length,
  );
  return {
    page: page.name,
    scripts: files.length,
    gzipBytes: sizes.reduce((total, size) => total + size, 0),
  } satisfies FirstLoad;
}

function differingRuns(page: Page, cache: string, counts: number[]): string[] {
  const different = [...new Set(counts)].sort((left, right) => left - right);
  return different.length > 1
    ? [
        `${page.name}, ${cache}: the runs gave different counts (${different.join(", ")}); the table has the median`,
      ]
    : [];
}

async function measurePage(
  page: Page,
  session: AppSession,
  client: Client,
  options: MeasureOptions,
): Promise<MeasuredPage | null> {
  const warmUp = await session.open(page.path, "expired");
  if (warmUp.status === 404) {
    return null;
  }
  assertOpened(page, warmUp);

  const since = await databaseTime(client);
  const requests: {
    cache: "fresh" | "expired";
    start: string;
    end: string;
    response: PageResponse;
  }[] = [];
  for (let index = 0; index < options.runs; index += 1) {
    for (const cache of ["fresh", "expired"] as const) {
      await session.keepCacheFresh();
      const start = await writeMark(client);
      const response = await session.open(page.path, cache);
      await delay(SETTLE_MS);
      const end = await writeMark(client);
      assertOpened(page, response);
      requests.push({ cache, start, end, response });
    }
  }

  const log = await readLogUntil(
    options.readLog,
    since,
    requests.at(-1)?.end ?? "",
  );
  const countsOf = (cache: "fresh" | "expired") =>
    requests
      .filter((request) => request.cache === cache)
      .map(({ start, end }) => countStatements(logBetween(log, start, end)));
  const fresh = countsOf("fresh");
  const expired = countsOf("expired");
  if (Math.max(...expired) === 0) {
    throw new Error(
      `${page.name} ran no SQL in ${databaseLabel(options.databaseUrl)}. Does the app use this database?`,
    );
  }

  const freshResponses = requests
    .filter(({ cache }) => cache === "fresh")
    .map(({ response }) => response);
  const times = freshResponses.map(({ ttfbMs }) => ttfbMs);
  const html = freshResponses.at(-1)?.html ?? Buffer.alloc(0);
  return {
    measurement: {
      page: page.name,
      freshStatements: percentile(fresh, 50),
      expiredStatements: percentile(expired, 50),
      htmlBytes: html.length,
      gzipBytes: gzipSync(html).length,
      ttfbP50Ms: percentile(times, 50),
      ttfbP95Ms: percentile(times, 95),
    },
    firstLoad: measureFirstLoad(page, html, options.nextDir),
    notes: [
      ...differingRuns(page, "fresh", fresh),
      ...differingRuns(page, "expired", expired),
    ],
  };
}

function staticFiles(nextDir: string): string[] {
  return readdirSync(path.join(nextDir, "static"), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name);
}

function firstLoadTable(rows: FirstLoad[]): string {
  return [
    "| Page | Scripts, first load | JavaScript, gzip |",
    "| --- | ---: | ---: |",
    ...rows.map(
      (row) => `| ${row.page} | ${row.scripts} | ${kilobytes(row.gzipBytes)} |`,
    ),
  ].join("\n");
}

export async function measureCommand(options: MeasureOptions): Promise<string> {
  assertPerfDatabase(options.databaseUrl);
  const files = staticFiles(options.nextDir);
  const { origin } = new URL(options.appUrl);

  return withStatementLog(options.databaseUrl, async (client) => {
    const sessions = new Map<string, AppSession>();
    const measured: MeasuredPage[] = [];
    const notes: string[] = [];
    for (const page of options.pages) {
      const session =
        sessions.get(page.email) ?? new AppSession(origin, options.signal);
      if (!sessions.has(page.email)) {
        await session.signIn(page.email, options.adminPassword);
        sessions.set(page.email, session);
      }
      console.error(`Measuring ${page.name}`);
      const result = await measurePage(page, session, client, options);
      if (result === null) {
        notes.push(`${page.name}: ${page.path} answered 404, not measured`);
      } else {
        measured.push(result);
        notes.push(...result.notes);
      }
    }
    const scripts = files.filter((name) => name.endsWith(".js"));
    return [
      pagesTable(measured.map(({ measurement }) => measurement)),
      firstLoadTable(measured.map(({ firstLoad }) => firstLoad)),
      `Files in \`static\`: ${files.length}, of which JavaScript: ${scripts.length}`,
      ...(notes.length > 0
        ? [notes.map((note) => `- ${note}`).join("\n")]
        : []),
    ].join("\n\n");
  });
}

function extraPage(value: string): Page {
  const separator = value.indexOf("=/");
  if (separator < 1) {
    throw new Error('Pass an extra page as --page "Name=/path"');
  }
  return {
    name: value.slice(0, separator),
    path: value.slice(separator + 1),
    email: PERF_ADMIN_EMAIL,
  };
}

function logReader(container?: string, file?: string): LogReader {
  if (container !== undefined && file === undefined) {
    return containerLog(container);
  }
  if (file !== undefined && container === undefined) {
    return fileLog(file);
  }
  throw new Error("Pass --postgres-container <name> or --postgres-log <file>");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      "app-url": { type: "string" },
      "next-dir": { type: "string", default: ".next" },
      "postgres-container": { type: "string" },
      "postgres-log": { type: "string" },
      runs: { type: "string", default: DEFAULT_RUNS },
      page: { type: "string", multiple: true, default: [] },
    },
  });
  const databaseUrl = process.env.PERF_DATABASE_URL;
  const adminPassword = process.env.PERF_ADMIN_PASSWORD;
  const appUrl = values["app-url"];
  const runs = Number(values.runs);
  if (!databaseUrl || !adminPassword) {
    throw new Error("Set PERF_DATABASE_URL and PERF_ADMIN_PASSWORD");
  }
  if (!appUrl || !URL.canParse(appUrl)) {
    throw new Error("Pass --app-url, for example http://localhost:4100");
  }
  if (!Number.isInteger(runs) || runs < 1) {
    throw new Error("--runs must be a whole number from 1");
  }

  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => stop.abort(new Error(`Stopped by ${signal}`)));
  }
  console.log(
    await measureCommand({
      appUrl,
      databaseUrl,
      adminPassword,
      nextDir: values["next-dir"],
      readLog: logReader(values["postgres-container"], values["postgres-log"]),
      runs,
      pages: [...PAGES, ...values.page.map(extraPage)],
      signal: stop.signal,
    }),
  );
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
