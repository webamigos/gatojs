import http from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { ORG_1, until, USER_1, type Arrival } from "./service-world";

const SETTLE_MS = 15;
const CLOSE_POLL_MS = 10;
const CLOSE_POLLS = 100;
const realSetTimeout = globalThis.setTimeout;

export const PROCESS = {
  method: "POST",
  path: "/v1/reports/{reportId}/process",
  params: { reportId: "r-1" },
  body: { title: "Zażółć" },
  idempotencyKey: "process-report-1",
  response: z.object({ ok: z.boolean() }),
} as const;

export const STEP = z.object({ step: z.number() });

export interface Work {
  arrival: Arrival;
  openAnswer(status?: number): Promise<void>;
  openAnswerWithoutLength(): Promise<void>;
  write(part: string | Uint8Array): Promise<void>;
  pour(part: string): void;
  unsentBytes(): number;
  end(part?: string): void;
  endWithoutClosing(part: string): void;
  cut(): void;
  reset(): void;
  closesWithinOneSecond(): Promise<boolean>;
}

export interface StreamService {
  url: string;
  arrivals: Arrival[];
  work(): Promise<Work>;
}

const running: http.Server[] = [];

export function settle(ms = SETTLE_MS): Promise<void> {
  return new Promise((resolve) => {
    realSetTimeout(resolve, ms);
  });
}

function workOf(arrival: Arrival, response: http.ServerResponse): Work {
  const { socket } = response;
  return {
    arrival,
    async openAnswer(status = 200) {
      response.writeHead(status);
      response.flushHeaders();
      await settle();
    },
    async openAnswerWithoutLength() {
      response.useChunkedEncodingByDefault = false;
      response.writeHead(200, { Connection: "close" });
      response.flushHeaders();
      await settle();
    },
    async write(part) {
      await new Promise<void>((resolve) => {
        response.write(part, () => resolve());
      });
      await settle();
    },
    pour(part) {
      response.write(part);
    },
    unsentBytes: () => response.writableLength,
    end(part) {
      response.end(part);
    },
    endWithoutClosing(part) {
      response.write(part);
      socket?.write("0\r\n\r\n");
    },
    cut() {
      socket?.destroy();
    },
    reset() {
      socket?.resetAndDestroy();
    },
    async closesWithinOneSecond() {
      for (let poll = 0; poll < CLOSE_POLLS; poll += 1) {
        if (socket?.destroyed !== false) {
          return true;
        }
        await settle(CLOSE_POLL_MS);
      }
      return false;
    },
  };
}

export async function startStreamService(): Promise<StreamService> {
  const arrivals: Arrival[] = [];
  const works: Work[] = [];

  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const arrival = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
        atMs: 0,
      };
      arrivals.push(arrival);
      works.push(workOf(arrival, response));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  running.push(server);

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    arrivals,
    async work() {
      await until(
        () => works.length > 0,
        () => "no request arrived",
      );
      return works[0] as Work;
    },
  };
}

export async function endStreams(): Promise<void> {
  await Promise.all(
    running.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
}

export function jobContext(
  overrides: Partial<OrganizationJobContext> = {},
): OrganizationJobContext {
  return {
    organizationId: ORG_1,
    actorUserId: USER_1,
    serviceMode: false,
    timezone: "Europe/Warsaw",
    enqueuedAt: new Date("2026-12-22T09:00:00Z"),
    jobId: "job-1",
    attempt: 1,
    maxAttempts: 3,
    signal: new AbortController().signal,
    log: {} as OrganizationJobContext["log"],
    progress: async () => undefined,
    enqueue: async () => ({ outboxId: "outbox-1", duplicate: false }),
    ...overrides,
  };
}
