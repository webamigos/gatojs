import type { LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { isBlockedAddress } from "./blocked-address";
import { checkOutboundUrl, withoutIpv6Brackets } from "./check-url";
import type { OutboundPolicy } from "./policy";
import { hostResolver, type LookupAll } from "./resolve-host";

export interface SafeFetchInit {
  method: "POST";
  headers: Record<string, string>;
  body: string;
  signal?: AbortSignal;
}

export interface SafeFetchResult {
  status: number;
  headers: Record<string, string>;
  bodySnippet: string;
  durationMs: number;
}

export type SafeFetchErrorCode =
  | "blocked-address"
  | "dns"
  | "connect"
  | "timeout"
  | "tls"
  | "response-too-large";

export interface SafeFetchIo {
  lookup?: LookupAll;
  request?: typeof https.request;
}

type Answer = Omit<SafeFetchResult, "durationMs">;

const CONNECT_TIMEOUT_MS = 5_000;
const TOTAL_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_BYTES = 65_536;
const BODY_SNIPPET_CHARACTERS = 1_024;
const SWITCHING_PROTOCOLS = 101;
const TLS_ERROR_CODE = /CERT|TLS|SSL|EPROTO|UNABLE_TO|INVALID_CA/;

export class SafeFetchError extends Error {
  name = "SafeFetchError";
  readonly code: SafeFetchErrorCode;

  constructor(code: SafeFetchErrorCode, cause?: unknown) {
    super(code);
    this.code = code;
    this.cause = cause;
  }
}

function connectionErrorCode(error: NodeJS.ErrnoException): SafeFetchErrorCode {
  return TLS_ERROR_CODE.test(String(error.code)) ? "tls" : "connect";
}

async function resolveCheckedAddress(
  url: URL,
  policy: OutboundPolicy,
  lookup: LookupAll,
  signal: AbortSignal,
): Promise<LookupAddress> {
  const addresses = await lookup(withoutIpv6Brackets(url.hostname), {
    all: true,
    signal,
  }).catch((cause: unknown) => {
    throw new SafeFetchError("dns", cause);
  });
  if (addresses.some(({ address }) => isBlockedAddress(address, policy))) {
    throw new SafeFetchError("blocked-address");
  }
  const [first] = addresses;
  if (first === undefined) {
    throw new SafeFetchError("dns");
  }
  return first;
}

function lookupPinnedTo(pinned: LookupAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all) {
      callback(null, [pinned]);
    } else {
      callback(null, pinned.address, pinned.family);
    }
  };
}

function answerOf(response: http.IncomingMessage, body: Buffer): Answer {
  return {
    status: Number(response.statusCode),
    headers: Object.fromEntries(
      Object.entries(response.headers).map(([name, value]) => [
        name,
        String(value),
      ]),
    ),
    bodySnippet: body.toString("utf8").slice(0, BODY_SNIPPET_CHARACTERS),
  };
}

function openRequest(
  address: LookupAddress,
  url: URL,
  { method, headers }: SafeFetchInit,
  signal: AbortSignal,
  injectedRequest: SafeFetchIo["request"],
): http.ClientRequest {
  const transport = url.protocol === "http:" ? http : https;
  const request = injectedRequest ?? transport.request;

  try {
    return request(url, {
      method,
      headers,
      signal,
      lookup: lookupPinnedTo(address),
      // WHY: a pooled socket of the global agent would skip the pinned address.
      agent: new transport.Agent(),
      // WHY: NODE_TLS_REJECT_UNAUTHORIZED=0 set for another integration must not reach these requests.
      rejectUnauthorized: true,
    });
  } catch (cause) {
    throw new SafeFetchError("connect", cause);
  }
}

function sendTo(
  address: LookupAddress,
  url: URL,
  init: SafeFetchInit,
  signal: AbortSignal,
  injectedRequest: SafeFetchIo["request"],
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const outgoing = openRequest(address, url, init, signal, injectedRequest);

    const fail = (code: SafeFetchErrorCode, cause?: unknown) => {
      clearTimeout(connectTimer);
      reject(new SafeFetchError(code, cause));
      outgoing.destroy();
    };
    const failConnection = (error: Error) =>
      fail(connectionErrorCode(error), error);
    const connectTimer = setTimeout(() => fail("connect"), CONNECT_TIMEOUT_MS);

    outgoing.on("socket", (socket) => {
      socket.on("connect", () => clearTimeout(connectTimer));
    });
    outgoing.on("error", failConnection);
    outgoing.on("upgrade", () => fail("connect"));
    outgoing.on("response", (response) => {
      if (response.statusCode === SWITCHING_PROTOCOLS) {
        fail("connect");
        return;
      }
      const chunks: Buffer[] = [];
      let receivedBytes = 0;
      response.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        receivedBytes += chunk.length;
        if (receivedBytes > MAX_RESPONSE_BYTES) {
          fail("response-too-large");
        }
      });
      response.on("error", failConnection);
      response.on("end", () =>
        resolve(answerOf(response, Buffer.concat(chunks))),
      );
    });
    outgoing.end(init.body);
  });
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  });
}

export async function safeFetch(
  url: string,
  init: SafeFetchInit,
  policy: OutboundPolicy,
  io: SafeFetchIo = {},
): Promise<SafeFetchResult> {
  const startedAt = performance.now();
  init.signal?.throwIfAborted();
  const checked = checkOutboundUrl(url, policy);
  if (!checked.ok) {
    throw new SafeFetchError("blocked-address", checked.problem);
  }

  const deadline = new AbortController();
  const signal = AbortSignal.any([
    deadline.signal,
    ...(init.signal ? [init.signal] : []),
  ]);
  const deliver = async () => {
    const address = await resolveCheckedAddress(
      checked.url,
      policy,
      io.lookup ?? hostResolver(policy),
      signal,
    );
    signal.throwIfAborted();
    return sendTo(address, checked.url, init, signal, io.request);
  };
  const totalTimer = setTimeout(
    () => deadline.abort(new SafeFetchError("timeout")),
    TOTAL_TIMEOUT_MS,
  );

  try {
    const answer = await Promise.race([rejectOnAbort(signal), deliver()]);
    return {
      ...answer,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    clearTimeout(totalTimer);
  }
}
