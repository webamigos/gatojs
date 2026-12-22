import type { LookupAddress } from "node:dns";
import type http from "node:http";
import type https from "node:https";
import { createRequire } from "node:module";
import { isIP } from "node:net";
import { Duplex } from "node:stream";
import { urlToHttpOptions } from "node:url";
import { vi } from "vitest";

// WHY: require skips vi.mock, so the fake keeps the real HTTP client when a test mocks node:http.
const realHttp = createRequire(import.meta.url)("node:http") as typeof http;
const realSetImmediate = globalThis.setImmediate;

type LookupOption = (
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: (
    error: Error | null,
    address?: string | LookupAddress[],
    family?: number,
  ) => void,
) => void;

export type CapturedOptions = https.RequestOptions & {
  autoSelectFamily?: boolean;
};

export interface FakeServer {
  tls?: boolean;
  neverConnects?: boolean;
  connectAfterMs?: number;
  failure?: {
    phase: "connect" | "handshake" | "waiting" | "body";
    code: string;
  };
  neverAnswers?: boolean;
  answerAfterMs?: number;
  status?: number;
  headers?: Record<string, string>;
  body?: readonly (string | Buffer)[];
  chunkEveryMs?: number;
  neverEnds?: boolean;
}

class FakeSocket extends Duplex {
  connecting = true;
  encrypted = true;
  authorized = true;
  sent = Buffer.alloc(0);
  private readonly timers = new Set<NodeJS.Timeout>();
  private idleTimer: NodeJS.Timeout | undefined;
  private idleMs = 0;

  _read(): void {
    this.touch();
  }

  _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.sent = Buffer.concat([this.sent, chunk]);
    this.touch();
    done();
  }

  _destroy(error: Error | null, done: (error: Error | null) => void): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    clearTimeout(this.idleTimer);
    done(error);
  }

  later(ms: number, run: () => void): void {
    const guarded = () => {
      if (!this.destroyed) {
        run();
      }
    };
    if (ms === 0) {
      realSetImmediate(guarded);
      return;
    }
    this.timers.add(setTimeout(guarded, ms));
  }

  setTimeout(ms: number, listener?: () => void): this {
    this.idleMs = ms;
    if (listener !== undefined) {
      this.once("timeout", listener);
    }
    this.touch();
    return this;
  }

  setNoDelay(): this {
    return this;
  }

  setKeepAlive(): this {
    return this;
  }

  ref(): this {
    return this;
  }

  unref(): this {
    return this;
  }

  private touch(): void {
    clearTimeout(this.idleTimer);
    if (this.idleMs > 0 && !this.destroyed) {
      this.idleTimer = setTimeout(() => this.emit("timeout"), this.idleMs);
    }
  }
}

function codedError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

function mergedOptions(args: readonly unknown[]): CapturedOptions {
  return args.reduce<CapturedOptions>((merged, arg) => {
    if (typeof arg === "string" || arg instanceof URL) {
      return { ...merged, ...urlToHttpOptions(new URL(arg)) };
    }
    return typeof arg === "object" ? { ...merged, ...arg } : merged;
  }, {});
}

function resolveAsNode(
  options: CapturedOptions,
  done: (error: Error | null, address: string) => void,
): void {
  const host = String(options.hostname ?? options.host);
  if (isIP(host) !== 0) {
    done(null, host);
    return;
  }
  if (options.lookup === undefined) {
    done(codedError("TEST_REQUEST_WITHOUT_LOOKUP"), "");
    return;
  }
  const all =
    options.autoSelectFamily !== false &&
    options.family !== 4 &&
    options.family !== 6;
  const lookup = options.lookup as unknown as LookupOption;
  lookup(host, all ? { all: true } : {}, (error, address) => {
    const target = all ? (address as LookupAddress[])?.[0]?.address : address;
    if (error !== null && error !== undefined) {
      done(error, "");
    } else if (typeof target !== "string" || isIP(target) === 0) {
      done(codedError("ERR_INVALID_IP_ADDRESS"), "");
    } else {
      done(null, target);
    }
  });
}

function sendBody(socket: FakeSocket, server: FakeServer): void {
  const chunks = [...(server.body ?? [])];
  const next = () => {
    const chunk = chunks.shift();
    if (chunk !== undefined) {
      socket.push(chunk);
      socket.later(server.chunkEveryMs ?? 0, next);
      return;
    }
    if (server.failure?.phase === "body") {
      fail(socket, server.failure.code);
      return;
    }
    if (server.neverEnds !== true) {
      socket.push(null);
    }
  };
  next();
}

function answer(socket: FakeSocket, server: FakeServer): void {
  const headers = Object.entries({
    Connection: "close",
    ...server.headers,
  }).map(([name, value]) => `${name}: ${value}\r\n`);
  socket.push(
    `HTTP/1.1 ${server.status ?? 200} Status\r\n${headers.join("")}\r\n`,
  );
  sendBody(socket, server);
}

function fail(socket: FakeSocket, code: string): void {
  socket.destroy(codedError(code));
}

function establish(socket: FakeSocket, server: FakeServer): void {
  if (server.failure?.phase === "connect") {
    fail(socket, server.failure.code);
    return;
  }
  socket.connecting = false;
  socket.emit("connect");
  if (server.failure?.phase === "handshake") {
    fail(socket, server.failure.code);
    return;
  }
  if (server.tls !== false) {
    socket.emit("secureConnect");
  }
  if (server.failure?.phase === "waiting") {
    fail(socket, server.failure.code);
    return;
  }
  if (server.neverAnswers !== true) {
    socket.later(server.answerAfterMs ?? 0, () => answer(socket, server));
  }
}

export function fakeHttps(server: FakeServer = {}) {
  const requests: CapturedOptions[] = [];
  const connectedAddresses: string[] = [];
  const sockets: FakeSocket[] = [];

  function openSocket(options: CapturedOptions): FakeSocket {
    const socket = new FakeSocket();
    sockets.push(socket);
    if (options.timeout !== undefined) {
      socket.setTimeout(options.timeout);
    }
    socket.later(0, () =>
      resolveAsNode(options, (error, address) => {
        if (error !== null) {
          socket.destroy(error);
          return;
        }
        connectedAddresses.push(address);
        if (server.neverConnects !== true) {
          socket.later(server.connectAfterMs ?? 0, () =>
            establish(socket, server),
          );
        }
      }),
    );
    return socket;
  }

  const request = vi.fn((...args: unknown[]) => {
    const options = mergedOptions(args);
    requests.push(options);
    const callback = args.find((arg) => typeof arg === "function");
    return realHttp.request(
      {
        ...options,
        protocol: "http:",
        defaultPort: server.tls === false ? 80 : 443,
        agent: undefined,
        createConnection: () => openSocket(options),
      } as http.RequestOptions,
      callback as (response: http.IncomingMessage) => void,
    );
  });

  return {
    request: request as unknown as typeof https.request,
    requests,
    connectedAddresses,
    sockets,
    sentText: () => sockets[0]?.sent.toString("utf8") ?? "",
  };
}

export async function flush(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise<void>((resolve) => {
      realSetImmediate(resolve);
    });
  }
}

export async function advance(ms: number): Promise<void> {
  await flush();
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

export function useFakeClock(): void {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "setImmediate",
      "clearImmediate",
      "Date",
      "performance",
      "hrtime",
    ],
  });
}

export function track<T>(promise: Promise<T>) {
  const outcome: { settled: boolean; value?: T; error?: unknown } = {
    settled: false,
  };
  promise.then(
    (value) => {
      outcome.settled = true;
      outcome.value = value;
    },
    (error: unknown) => {
      outcome.settled = true;
      outcome.error = error;
    },
  );
  return outcome;
}
