import http from "node:http";
import type { AddressInfo } from "node:net";
import { vi } from "vitest";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  defineExternalService,
  type ExternalService,
  type ExternalServiceDefinition,
} from "@/shared/lib/external-services";
import { verifyWebhook } from "@/shared/lib/signing/webhook-signature";

export const ORG_1 = "0190a000-0000-7000-8000-000000000001";
export const USER_1 = "0190a000-0000-7000-8000-000000000002";
export const ORG_2 = "0190a000-0000-7000-8000-000000000003";
export const SECRET_A = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
export const SECRET_B = "whsec_AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=";

export const CALLER: OrgContext = {
  userId: USER_1,
  organizationId: ORG_1,
  orgRole: "admin",
  memberRole: "admin",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "Europe/Warsaw",
};

export interface Arrival {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: string;
  atMs: number;
}

export type Answer =
  | "never"
  | "reset"
  | { status: number; headers?: Record<string, string>; body?: string };

export interface TestService {
  url: string;
  arrivals: Arrival[];
  arrived(count: number): Promise<void>;
  openSockets(): number;
  stop(): Promise<void>;
}

const START = "2026-12-22T09:00:00.000Z";
const POLL_MS = 2;
const POLLS = 2_500;

const realSetTimeout = globalThis.setTimeout;
const running: TestService[] = [];
let startedAt = 0;
let timers: { delays: () => number[]; passed: Map<number, number> } | undefined;

export async function until(
  isTrue: () => boolean,
  problem: () => string,
): Promise<void> {
  for (let poll = 0; poll < POLLS; poll += 1) {
    if (isTrue()) {
      return;
    }
    await new Promise((resolve) => realSetTimeout(resolve, POLL_MS));
  }
  throw new Error(problem());
}

function elapsedMs(): number {
  return Date.now() - startedAt;
}

// WHY: only the timers and clocks that the client reads are fake; sockets need the real
// setImmediate and nextTick, so a request travels while the fake time stands still.
export function freezeTime(): void {
  vi.useFakeTimers({
    now: new Date(START),
    toFake: ["setTimeout", "clearTimeout", "Date", "performance"],
  });
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  const setTimer = vi.spyOn(globalThis, "setTimeout");
  startedAt = Date.now();
  timers = {
    delays: () => setTimer.mock.calls.map(([, delay]) => Number(delay)),
    passed: new Map(),
  };
}

export function timerDelays(): number[] {
  return timers?.delays() ?? [];
}

export async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

export async function passWait(ms: number): Promise<void> {
  const passed = timers?.passed ?? new Map<number, number>();
  const wanted = (passed.get(ms) ?? 0) + 1;
  await until(
    () => timerDelays().filter((delay) => delay === ms).length >= wanted,
    () => `no wait of ${ms} ms; timers so far: ${timerDelays().join(", ")}`,
  );
  passed.set(ms, wanted);
  await pass(ms);
}

export type Ending =
  { value: unknown; atMs: number } | { error: unknown; atMs: number };

export function endingOf(call: Promise<unknown>): Promise<Ending> {
  return call.then(
    (value) => ({ value, atMs: elapsedMs() }),
    (error: unknown) => ({ error, atMs: elapsedMs() }),
  );
}

export async function startService(
  ...answers: readonly [Answer, ...Answer[]]
): Promise<TestService> {
  const arrivals: Arrival[] = [];
  let open = 0;

  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const answer = answers[Math.min(arrivals.length, answers.length - 1)];
      arrivals.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
        atMs: elapsedMs(),
      });
      if (answer === "never" || answer === undefined) {
        return;
      }
      if (answer === "reset") {
        request.socket.destroy();
        return;
      }
      response.writeHead(answer.status, answer.headers).end(answer.body);
    });
  });
  server.on("connection", (socket) => {
    open += 1;
    socket.on("close", () => {
      open -= 1;
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const service: TestService = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    arrivals,
    arrived: (count) =>
      until(
        () => arrivals.length >= count,
        () => `expected ${count} requests, received ${arrivals.length}`,
      ),
    openSockets: () => open,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
  running.push(service);
  return service;
}

export async function closedPortUrl(): Promise<string> {
  const service = await startService("never");
  await service.stop();
  return service.url;
}

export async function endWorld(): Promise<void> {
  vi.restoreAllMocks();
  vi.useRealTimers();
  timers = undefined;
  await Promise.all(running.splice(0).map((service) => service.stop()));
}

export function reportsAt(
  url: string,
  options: Partial<Omit<ExternalServiceDefinition, "id" | "env">> & {
    previousSecret?: string;
  } = {},
): ExternalService {
  const { previousSecret, ...definition } = options;
  return defineExternalService({
    id: "reports",
    env: () => ({
      url,
      secret: SECRET_A,
      ...(previousSecret === undefined ? {} : { previousSecret }),
    }),
    ...definition,
  });
}

export function header(arrival: Arrival | undefined, name: string): string {
  return String(arrival?.headers[name]);
}

export function sentContext(arrival: Arrival | undefined): unknown {
  return JSON.parse(
    Buffer.from(header(arrival, "gato-context"), "base64url").toString("utf8"),
  );
}

export function verifyArrival(
  arrival: Arrival | undefined,
  secret: string,
  expected: { idempotencyKey: string; bodyHash: string },
) {
  return verifyWebhook({
    secrets: [secret],
    headers: {
      "webhook-id": header(arrival, "webhook-id"),
      "webhook-timestamp": header(arrival, "webhook-timestamp"),
      "webhook-signature": header(arrival, "webhook-signature"),
    },
    body: [
      "gato-service-v1",
      arrival?.method,
      arrival?.url,
      header(arrival, "gato-context"),
      expected.idempotencyKey,
      expected.bodyHash,
    ].join("\n"),
    now: () => 1797930000,
  });
}
