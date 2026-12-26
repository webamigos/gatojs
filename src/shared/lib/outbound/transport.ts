import type { LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction, TcpSocketConnectOpts } from "node:net";
import { withoutIpv6Brackets } from "./check-url";
import { orAbort } from "./or-abort";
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

interface OutboundHead {
  status: number;
  headers: Record<string, string>;
}

export interface OutboundAnswer extends OutboundHead {
  body: Buffer;
}

export interface OutboundStream extends OutboundHead {
  chunks: AsyncIterable<Buffer>;
}

export interface OutboundIo {
  request?: typeof https.request;
}

const SWITCHING_PROTOCOLS = 101;
const MAX_TRIED_ADDRESSES = 4;
const MIN_ADDRESS_ATTEMPT_MS = 10;
const TLS_ERROR_CODE = /CERT|TLS|SSL|EPROTO|UNABLE_TO|INVALID_CA/;

function connectionErrorCode(error: NodeJS.ErrnoException): SafeFetchErrorCode {
  return TLS_ERROR_CODE.test(String(error.code)) ? "tls" : "connect";
}

type CheckedAddresses = readonly [LookupAddress, ...LookupAddress[]];

async function resolveCheckedAddresses(
  url: URL,
  policy: AddressPolicy,
  signal: AbortSignal,
): Promise<CheckedAddresses> {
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
  const [first, ...others] = addresses;
  if (first === undefined) {
    throw new SafeFetchError("dns");
  }
  return [first, ...others];
}

function addressesToTry([
  first,
  ...others
]: CheckedAddresses): CheckedAddresses {
  const next = others.slice(0, MAX_TRIED_ADDRESSES - 1);
  const otherFamily = others.find(({ family }) => family !== first.family);
  if (otherFamily === undefined || next.includes(otherFamily)) {
    return [first, ...next];
  }
  return [first, ...next.slice(0, -1), otherFamily];
}

function lookupPinnedTo(pinned: CheckedAddresses): LookupFunction {
  return (_hostname, options, callback) => {
    if (options.all) {
      callback(null, [...pinned]);
    } else {
      const [first] = pinned;
      callback(null, first.address, first.family);
    }
  };
}

function headOf(response: http.IncomingMessage): OutboundHead {
  return {
    status: Number(response.statusCode),
    headers: Object.fromEntries(
      Object.entries(response.headers).map(([name, value]) => [
        name,
        String(value),
      ]),
    ),
  };
}

// WHY: Node adds no length to a DELETE body, and the server would read it as the next request.
function contentLengthOf(body: string | undefined): Record<string, string> {
  return body === undefined
    ? {}
    : { "Content-Length": String(Buffer.byteLength(body)) };
}

// WHY: Node passes this option on to the socket, but the types of https.request leave it out.
type ConnectionOptions = https.RequestOptions &
  Pick<TcpSocketConnectOpts, "autoSelectFamilyAttemptTimeout">;

function attemptTimeoutPerAddress(
  addresses: CheckedAddresses,
  connectTimeoutMs: number,
): number {
  return Math.max(
    MIN_ADDRESS_ATTEMPT_MS,
    Math.floor(connectTimeoutMs / addresses.length),
  );
}

function openRequest(
  addresses: CheckedAddresses,
  { url, method, headers, body }: OutboundRequest,
  connectTimeoutMs: number,
  signal: AbortSignal,
  injectedRequest: OutboundIo["request"],
): http.ClientRequest {
  const transport = url.protocol === "http:" ? http : https;
  const request = injectedRequest ?? transport.request;

  const options: ConnectionOptions = {
    method,
    headers: { ...headers, ...contentLengthOf(body) },
    signal,
    lookup: lookupPinnedTo(addresses),
    // WHY: by default Node gives every address but the last only 250 ms to connect.
    autoSelectFamilyAttemptTimeout: attemptTimeoutPerAddress(
      addresses,
      connectTimeoutMs,
    ),
    // WHY: a pooled socket of the global agent would skip the pinned addresses.
    agent: new transport.Agent(),
    // WHY: NODE_TLS_REJECT_UNAUTHORIZED=0 set for another integration must not reach these requests.
    rejectUnauthorized: true,
  };

  try {
    return request(url, options);
  } catch (cause) {
    throw new SafeFetchError("connect", cause);
  }
}

function sendTo(
  addresses: CheckedAddresses,
  request: OutboundRequest,
  connectTimeoutMs: number,
  signal: AbortSignal,
  injectedRequest: OutboundIo["request"],
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const outgoing = openRequest(
      addresses,
      request,
      connectTimeoutMs,
      signal,
      injectedRequest,
    );

    const fail = (code: SafeFetchErrorCode, cause?: unknown) => {
      clearTimeout(connectTimer);
      reject(new SafeFetchError(code, cause));
      outgoing.destroy();
    };
    const connectTimer = setTimeout(() => fail("connect"), connectTimeoutMs);

    outgoing.on("socket", (socket) => {
      socket.on("connect", () => clearTimeout(connectTimer));
    });
    const failToConnect = (error: Error) =>
      fail(connectionErrorCode(error), error);
    outgoing.on("error", failToConnect);
    outgoing.on("upgrade", () => fail("connect"));
    outgoing.on("response", (response) => {
      if (response.statusCode === SWITCHING_PROTOCOLS) {
        fail("connect");
        return;
      }
      // WHY: destroying the request, as fail does, drops the part of the body nobody has read yet.
      outgoing.off("error", failToConnect);
      // WHY: Node reports a lost connection only on the request when the body has no declared length.
      outgoing.on("error", (error) => {
        if (!response.complete) {
          response.destroy(error);
        }
      });
      resolve(response);
    });
    outgoing.end(request.body);
  });
}

function bodyError(error: unknown): SafeFetchError {
  return error instanceof SafeFetchError
    ? error
    : new SafeFetchError(
        connectionErrorCode(error as NodeJS.ErrnoException),
        error,
      );
}

async function* readChunks(
  response: http.IncomingMessage,
  maxResponseBytes: number,
  signal: AbortSignal,
): AsyncGenerator<Buffer> {
  let receivedBytes = 0;

  try {
    for await (const chunk of response as AsyncIterable<Buffer>) {
      receivedBytes += chunk.length;
      if (receivedBytes > maxResponseBytes) {
        throw new SafeFetchError("response-too-large");
      }
      yield chunk;
    }
  } catch (error) {
    signal.throwIfAborted();
    throw bodyError(error);
  }

  // WHY: once the socket has closed, Node does not tell the reader of a buffered body about an abort.
  signal.throwIfAborted();
}

export async function openOutbound(
  request: OutboundRequest,
  limits: OutboundLimits,
  policy: AddressPolicy,
  io: OutboundIo = {},
): Promise<OutboundStream> {
  request.signal?.throwIfAborted();
  const deadline = new AbortController();
  const signal = AbortSignal.any([
    deadline.signal,
    ...(request.signal ? [request.signal] : []),
  ]);
  const totalTimer = setTimeout(
    () => deadline.abort(new SafeFetchError("timeout")),
    limits.totalTimeoutMs,
  );
  const release = () => clearTimeout(totalTimer);

  try {
    const response = await orAbort(signal, async () => {
      const addresses = await resolveCheckedAddresses(
        request.url,
        policy,
        signal,
      );
      signal.throwIfAborted();
      return sendTo(
        addressesToTry(addresses),
        request,
        limits.connectTimeoutMs,
        signal,
        io.request,
      );
    });
    response.once("close", release);

    return {
      ...headOf(response),
      chunks: readChunks(response, limits.maxResponseBytes, signal),
    };
  } catch (error) {
    release();
    throw error;
  }
}

export async function collectBody(
  chunks: AsyncIterable<Buffer>,
): Promise<Buffer> {
  const received: Buffer[] = [];
  for await (const chunk of chunks) {
    received.push(chunk);
  }
  return Buffer.concat(received);
}

export async function sendOutbound(
  request: OutboundRequest,
  limits: OutboundLimits,
  policy: AddressPolicy,
  io: OutboundIo = {},
): Promise<OutboundAnswer> {
  const { status, headers, chunks } = await openOutbound(
    request,
    limits,
    policy,
    io,
  );

  return { status, headers, body: await collectBody(chunks) };
}
