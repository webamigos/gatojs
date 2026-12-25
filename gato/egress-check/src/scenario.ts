export type HttpFile = {
  field: string;
  name: string;
  type: string;
  bytes: Uint8Array;
  fields: Record<string, string>;
};

export type HttpRequest = {
  method: "GET" | "POST";
  url: string;
  headers?: Record<string, string>;
  json?: unknown;
  file?: HttpFile;
};

export type HttpResponse = {
  status: number;
  headers: Record<string, string[]>;
  body: Uint8Array;
};

export type HttpClient = (request: HttpRequest) => Promise<HttpResponse>;

export type ScenarioOptions = {
  http: HttpClient;
  appUrl: string;
  publicUrl: string;
  relayUrl: string;
  email: string;
  password: string;
  log: (message: string) => void;
};

export const INVITEE_EMAIL = "egress-member@example.com";

const ONE_PIXEL_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const RELAY_TIMEOUT_MS = 60_000;
const RELAY_POLL_MS = 2_000;
const BODY_EXCERPT_LENGTH = 300;

type RelayMessages = { messages?: { To?: { Address?: string }[] }[] };

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function bodyText(response: HttpResponse): string {
  return new TextDecoder().decode(response.body);
}

function expectStatus(
  step: string,
  response: HttpResponse,
  expected: number,
): void {
  if (response.status !== expected) {
    const excerpt = bodyText(response).slice(0, BODY_EXCERPT_LENGTH);
    throw new Error(
      `${step} returned ${response.status} (expected ${expected}): ${excerpt}`,
    );
  }
}

function cookieHeader(response: HttpResponse): string {
  const cookies = response.headers["set-cookie"] ?? [];
  return cookies
    .map((cookie) => cookie.split(";")[0].trim())
    .filter((pair) => pair.includes("="))
    .join("; ");
}

async function signIn(options: ScenarioOptions): Promise<string> {
  const response = await options.http({
    method: "POST",
    url: `${options.appUrl}/api/auth/sign-in/email`,
    headers: { origin: options.publicUrl },
    json: { email: options.email, password: options.password },
  });
  expectStatus("sign-in", response, 200);
  const cookie = cookieHeader(response);
  if (!cookie) {
    throw new Error("sign-in returned 200 without a session cookie");
  }
  return cookie;
}

async function invite(options: ScenarioOptions, cookie: string): Promise<void> {
  const response = await options.http({
    method: "POST",
    url: `${options.appUrl}/api/auth/organization/invite-member`,
    headers: { origin: options.publicUrl, cookie },
    json: { email: INVITEE_EMAIL, role: "member" },
  });
  expectStatus("invite", response, 200);
}

function relayHasMailFor(response: HttpResponse, address: string): boolean {
  const parsed = JSON.parse(bodyText(response)) as RelayMessages;
  return (parsed.messages ?? []).some((message) =>
    (message.To ?? []).some((recipient) => recipient.Address === address),
  );
}

async function waitForInvitationMail(options: ScenarioOptions): Promise<void> {
  const deadline = Date.now() + RELAY_TIMEOUT_MS;
  let last: HttpResponse | undefined;
  while (Date.now() <= deadline) {
    last = await options.http({
      method: "GET",
      url: `${options.relayUrl}/api/v1/messages`,
    });
    if (last.status === 200 && relayHasMailFor(last, INVITEE_EMAIL)) {
      return;
    }
    await sleep(RELAY_POLL_MS);
  }
  const excerpt = last ? bodyText(last).slice(0, BODY_EXCERPT_LENGTH) : "";
  throw new Error(
    `relay returned ${last?.status ?? "nothing"} without a mail to ${INVITEE_EMAIL} within 60 s: ${excerpt}`,
  );
}

async function upload(
  options: ScenarioOptions,
  cookie: string,
): Promise<string> {
  const response = await options.http({
    method: "POST",
    url: `${options.appUrl}/api/uploads`,
    headers: { origin: options.publicUrl, cookie },
    file: {
      field: "file",
      name: "egress-check.png",
      type: "image/png",
      bytes: Buffer.from(ONE_PIXEL_PNG, "base64"),
      fields: { purpose: "editor-image" },
    },
  });
  expectStatus("upload", response, 201);
  const { id } = JSON.parse(bodyText(response)) as { id?: string };
  if (!id) {
    throw new Error(
      `upload returned 201 without an id: ${bodyText(response).slice(0, BODY_EXCERPT_LENGTH)}`,
    );
  }
  return id;
}

async function download(
  options: ScenarioOptions,
  cookie: string,
  id: string,
): Promise<void> {
  const response = await options.http({
    method: "GET",
    url: `${options.appUrl}/api/uploads/${id}`,
    headers: { cookie },
  });
  expectStatus("download", response, 200);
  const contentType = response.headers["content-type"]?.[0] ?? "";
  if (!contentType.startsWith("image/")) {
    throw new Error(
      `download returned 200 with content-type "${contentType}" instead of an image`,
    );
  }
}

async function signInAsAdmin(options: ScenarioOptions): Promise<string> {
  options.log("signing in as the admin");
  return signIn(options);
}

export async function runScenario(options: ScenarioOptions): Promise<void> {
  const cookie = await signInAsAdmin(options);
  options.log(`inviting ${INVITEE_EMAIL}`);
  await invite(options, cookie);
  options.log("waiting for the invitation in the relay");
  await waitForInvitationMail(options);
  options.log("uploading an image");
  const id = await upload(options, cookie);
  options.log(`downloading upload ${id}`);
  await download(options, cookie, id);
}

export type JobsScenarioOptions = ScenarioOptions & {
  workerUrl: string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

export const TICK_JOB = "jobs.organization-schedules-tick";
export const WORKER_ALERT_TEXT = "No worker is running";

const WORKER_HEALTH_TIMEOUT_MS = 30_000;
const WORKER_HEALTH_RETRY_MS = 2_000;
const JOBS_PAGE_TIMEOUT_MS = 150_000;
const JOBS_PAGE_POLL_MS = 5_000;
const COMPLETED_CELL_INDEX = 5;

const FIRST_TABLE = /<table[\s\S]*?<\/table>/i;
const TABLE_ROW = /<tr[\s>][\s\S]*?<\/tr>/gi;
const TABLE_CELL = /<td[\s>][\s\S]*?<\/td>/gi;
const MARKUP = /<[^>]*>/g;
const WHOLE_NUMBER = /^\d+$/;

function cellText(cell: string): string {
  return cell.replace(MARKUP, "").trim();
}

export function completedCount(html: string, job: string): number | undefined {
  const table = FIRST_TABLE.exec(html)?.[0];
  if (table === undefined) {
    return undefined;
  }
  for (const row of table.match(TABLE_ROW) ?? []) {
    const cells = (row.match(TABLE_CELL) ?? []).map(cellText);
    if (cells[0] !== job) {
      continue;
    }
    const completed = cells[COMPLETED_CELL_INDEX];
    if (completed === undefined || !WHOLE_NUMBER.test(completed)) {
      return undefined;
    }
    return Number(completed);
  }
  return undefined;
}

async function waitForWorkerHealth(
  options: JobsScenarioOptions,
  wait: (ms: number) => Promise<void>,
  now: () => number,
): Promise<void> {
  const url = `${options.workerUrl}/health`;
  const deadline = now() + WORKER_HEALTH_TIMEOUT_MS;
  let lastObserved = "no answer";
  while (now() <= deadline) {
    try {
      const response = await options.http({ method: "GET", url });
      const body = bodyText(response).trim();
      if (response.status === 200 && body === "ok") {
        return;
      }
      lastObserved = `${response.status} ${body.slice(0, BODY_EXCERPT_LENGTH)}`;
    } catch (error) {
      lastObserved = error instanceof Error ? error.message : String(error);
    }
    await wait(WORKER_HEALTH_RETRY_MS);
  }
  throw new Error(
    `${url} did not return 200 ok within 30 s, last observed: ${lastObserved}`,
  );
}

const ALERT_BLOCK =
  /<([a-z][a-z0-9]*)\b[^>]*\brole="alert"[^>]*>([\s\S]*?)<\/\1>/gi;
const ALERT_TEXT_LENGTH = 200;

function alertTexts(html: string): string[] {
  return [...html.matchAll(ALERT_BLOCK)]
    .map((match) =>
      match[2]
        .replace(MARKUP, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, ALERT_TEXT_LENGTH),
    )
    .filter((text) => text !== "");
}

function alertsSuffix(texts: readonly string[]): string {
  return texts.length === 0 ? "" : ` | alerts: ${texts.join(" ; ")}`;
}

function hasWorkerAlert(alerts: readonly string[]): boolean {
  return alerts.some((text) => text.includes(WORKER_ALERT_TEXT));
}

function describeJobsPage(html: string, alerts: readonly string[]): string {
  if (hasWorkerAlert(alerts)) {
    return "worker alert present";
  }
  const completed = completedCount(html, TICK_JOB);
  return completed === undefined ? "not found" : `completed ${completed}`;
}

function jobsPageIsReady(html: string, alerts: readonly string[]): boolean {
  if (hasWorkerAlert(alerts)) {
    return false;
  }
  return (completedCount(html, TICK_JOB) ?? 0) >= 1;
}

async function waitForTickCompleted(
  options: JobsScenarioOptions,
  cookie: string,
  wait: (ms: number) => Promise<void>,
  now: () => number,
): Promise<void> {
  const deadline = now() + JOBS_PAGE_TIMEOUT_MS;
  let lastObserved = "no answer";
  let lastAlerts = "";
  while (now() <= deadline) {
    const response = await options.http({
      method: "GET",
      url: `${options.appUrl}/en/admin/jobs`,
      headers: { cookie },
    });
    expectStatus("admin jobs page", response, 200);
    const html = bodyText(response);
    const alerts = alertTexts(html);
    if (jobsPageIsReady(html, alerts)) {
      return;
    }
    lastObserved = describeJobsPage(html, alerts);
    lastAlerts = alertsSuffix(alerts);
    await wait(JOBS_PAGE_POLL_MS);
  }
  throw new Error(
    `${TICK_JOB} did not complete within 150 s, last observed: ${lastObserved}${lastAlerts}`,
  );
}

export async function runJobsScenario(
  options: JobsScenarioOptions,
): Promise<void> {
  const wait = options.sleep ?? sleep;
  const now = options.now ?? Date.now;
  options.log(`waiting for ${options.workerUrl}/health`);
  await waitForWorkerHealth(options, wait, now);
  const cookie = await signInAsAdmin(options);
  options.log(`waiting for ${TICK_JOB} to complete on the admin jobs page`);
  await waitForTickCompleted(options, cookie, wait, now);
}
