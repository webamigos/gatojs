import type { LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { withoutIpv6Brackets } from "./check-url";
import type { LookupAll } from "./resolve-host";
import { SafeFetchError, type SafeFetchErrorCode } from "./safe-fetch-error";

export type OutboundMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface OutboundRequest {
  url: URL;
  method: OutboundMethod;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export interface OutboundLimits {
  connectTimeoutMs: number;
  totalTimeoutMs: number;
  maxResponseBytes: number;
}

export interface AddressPolicy {
  lookup: LookupAll;
  isBlocked(address: string, url: URL): boolean;
}

export interface OutboundAnswer {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

export interface OutboundIo {
  request?: typeof https.request;
}

const SWITCHING_PROTOCOLS = 101;
const TLS_ERROR_CODE = /CERT|TLS|SSL|EPROTO|UNABLE_TO|INVALID_CA/;

function connectionErrorCode(error: NodeJS.ErrnoException): SafeFetchErrorCode {
  return TLS_ERROR_CODE.test(String(error.code)) ? "tls" : "connect";
}

async function resolveCheckedAddress(
  url: URL,
  policy: AddressPolicy,
  signal: AbortSignal,
): Promise<LookupAddress> {
  const addresses = await policy
    .lookup(withoutIpv6Brackets(url.hostname), {
      all: true,
      signal,
    })
    .catch((cause: unknown) => {
      throw new SafeFetchError("dns", cause);
    });
  if (addresses.some(({ address }) => policy.isBlocked(address, url))) {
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

function answerOf(
  response: http.IncomingMessage,
  body: Buffer,
): OutboundAnswer {
  return {
    status: Number(response.statusCode),
    headers: Object.fromEntries(
      Object.entries(response.headers).map(([name, value]) => [
        name,
        String(value),
      ]),
    ),
    body,
  };
}

// WHY: Node adds no length to a DELETE body, and the server would read it as the next request.
function contentLengthOf(body: string | undefined): Record<string, string> {
  return body === undefined
    ? {}
    : { "Content-Length": String(Buffer.byteLength(body)) };
}

function openRequest(
  address: LookupAddress,
  { url, method, headers, body }: OutboundRequest,
  signal: AbortSignal,
  injectedRequest: OutboundIo["request"],
): http.ClientRequest {
  const transport = url.protocol === "http:" ? http : https;
  const request = injectedRequest ?? transport.request;

  try {
    return request(url, {
      method,
      headers: { ...headers, ...contentLengthOf(body) },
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
  request: OutboundRequest,
  limits: OutboundLimits,
  signal: AbortSignal,
  injectedRequest: OutboundIo["request"],
): Promise<OutboundAnswer> {
  return new Promise((resolve, reject) => {
    const outgoing = openRequest(address, request, signal, injectedRequest);

    const fail = (code: SafeFetchErrorCode, cause?: unknown) => {
      clearTimeout(connectTimer);
      reject(new SafeFetchError(code, cause));
      outgoing.destroy();
    };
    const failConnection = (error: Error) =>
      fail(connectionErrorCode(error), error);
    const connectTimer = setTimeout(
      () => fail("connect"),
      limits.connectTimeoutMs,
    );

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
        if (receivedBytes > limits.maxResponseBytes) {
          fail("response-too-large");
        }
      });
      response.on("error", failConnection);
      response.on("end", () =>
        resolve(answerOf(response, Buffer.concat(chunks))),
      );
    });
    outgoing.end(request.body);
  });
}

function rejectOnAbort(
  signal: AbortSignal,
  settled: AbortSignal,
): Promise<never> {
  return new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), {
      signal: settled,
    });
  });
}

export async function sendOutbound(
  request: OutboundRequest,
  limits: OutboundLimits,
  policy: AddressPolicy,
  io: OutboundIo = {},
): Promise<OutboundAnswer> {
  request.signal?.throwIfAborted();
  const deadline = new AbortController();
  const settled = new AbortController();
  const signal = AbortSignal.any([
    deadline.signal,
    ...(request.signal ? [request.signal] : []),
  ]);
  const deliver = async () => {
    const address = await resolveCheckedAddress(request.url, policy, signal);
    signal.throwIfAborted();
    return sendTo(address, request, limits, signal, io.request);
  };
  const totalTimer = setTimeout(
    () => deadline.abort(new SafeFetchError("timeout")),
    limits.totalTimeoutMs,
  );

  try {
    return await Promise.race([
      rejectOnAbort(signal, settled.signal),
      deliver(),
    ]);
  } finally {
    clearTimeout(totalTimer);
    // WHY: a listener left on a long-lived signal keeps the whole answer in memory.
    settled.abort();
  }
}
