import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { operatorAddressPolicy } from "@/shared/lib/outbound/operator-policy";
import { SafeFetchError } from "@/shared/lib/outbound/safe-fetch-error";
import {
  collectBody,
  openOutbound,
  type OutboundAnswer,
  type OutboundLimits,
  type OutboundRequest,
  type OutboundStream,
} from "@/shared/lib/outbound/transport";
import { idleTimeoutMs, outboundLimits, streamTimeoutMs } from "./call-limits";
import { prepareRequest, signRequest } from "./prepared-request";
import { parseResult, type ResponseProblem } from "./response-body";
import { errorForStreamedCode } from "./response-error";
import {
  isSuccess,
  runServiceCall,
  transportFailure,
  unexpectedBody,
  type AttemptResult,
  type CallEnding,
  type ServiceCall,
  type ServiceConnection,
} from "./run-service-call";
import { readAnswer } from "./service-call";
import type { ServiceResponse, StreamOptions } from "./service-request";
import { eventReceiver } from "./stream-events";
import { filledLines, type StreamLine } from "./stream-lines";
import { parseMessage, type StreamMessage } from "./stream-message";
import { watchedChunks, watchStream, type StreamWatch } from "./stream-watch";
import type { TransportOverride } from "./transport-override";

type LastMessage = Exclude<StreamMessage, { kind: "event" }>;
type OnEventMessage = (event: unknown) => Promise<void>;

interface StreamCall<R extends z.ZodType | null> extends ServiceCall<R> {
  signal: AbortSignal;
}

interface StreamSending {
  signed: OutboundRequest;
  limits: OutboundLimits;
  override: TransportOverride | undefined;
}

async function* onlyChunk(body: Buffer): AsyncGenerator<Buffer> {
  yield body;
}

function streamOf({ status, headers, body }: OutboundAnswer): OutboundStream {
  return { status, headers, chunks: onlyChunk(body) };
}

async function readEnding<R extends z.ZodType | null>(
  { definition, request }: ServiceCall<R>,
  status: number,
  last: LastMessage,
): Promise<AttemptResult<ServiceResponse<R>>> {
  if (last.kind === "error") {
    return {
      ok: false,
      error: errorForStreamedCode(
        definition.id,
        status,
        last.code,
        request.errors ?? {},
      ),
    };
  }

  const parsed = await parseResult(request.response, last.value);
  return parsed.ok
    ? { ok: true, status, value: parsed.value }
    : unexpectedBody(definition.id, status, parsed.problem);
}

function isCutOff({ hasEnd }: StreamLine, problem: ResponseProblem): boolean {
  return !hasEnd && problem === "not-json";
}

function isLostConnection(error: unknown): boolean {
  return error instanceof SafeFetchError && error.code !== "response-too-large";
}

async function readMessages<R extends z.ZodType | null>(
  call: StreamCall<R>,
  { status, chunks }: OutboundStream,
  receiveEvent: OnEventMessage,
): Promise<AttemptResult<ServiceResponse<R>>> {
  const service = call.definition.id;
  let last: LastMessage | undefined;

  try {
    for await (const line of filledLines(chunks)) {
      const message = parseMessage(line.bytes);
      if (!message.ok) {
        if (isCutOff(line, message.problem)) {
          break;
        }
        return unexpectedBody(service, status, message.problem);
      }
      if (last !== undefined) {
        return unexpectedBody(service, status, "schema-mismatch");
      }
      if (message.value.kind === "event") {
        await receiveEvent(message.value.value);
      } else {
        last = message.value;
      }
    }
  } catch (error) {
    call.signal.throwIfAborted();
    if (last === undefined || !isLostConnection(error)) {
      throw error;
    }
  }

  // WHY: Node reports no error when a service that stopped half way ends its answer correctly.
  return last === undefined
    ? transportFailure(service, new SafeFetchError("connect"))
    : readEnding(call, status, last);
}

async function readStream<R extends z.ZodType | null>(
  call: StreamCall<R>,
  answer: OutboundStream,
  receiveEvent: OnEventMessage,
): Promise<AttemptResult<ServiceResponse<R>>> {
  return isSuccess(answer.status)
    ? readMessages(call, answer, receiveEvent)
    : readAnswer(call, { ...answer, body: await collectBody(answer.chunks) });
}

async function openAnswer(
  request: OutboundRequest,
  limits: OutboundLimits,
  watch: StreamWatch,
): Promise<OutboundStream> {
  watch.startSilence();
  const answer = await openOutbound(request, limits, operatorAddressPolicy());
  watch.endSilence();

  return answer;
}

async function sendStream<R extends z.ZodType | null>(
  call: StreamCall<R>,
  { signed, limits, override }: StreamSending,
  watch: StreamWatch,
  receiveEvent: OnEventMessage,
): Promise<AttemptResult<ServiceResponse<R>>> {
  const service = call.definition.id;
  const faked = override?.send(signed, call);
  if (faked instanceof SafeFetchError) {
    return transportFailure(service, faked);
  }

  try {
    const { chunks, ...head } =
      faked === undefined
        ? await openAnswer(signed, limits, watch)
        : streamOf(faked);
    const answer = { ...head, chunks: watchedChunks(chunks, watch) };
    return await readStream(call, answer, receiveEvent);
  } catch (error) {
    return transportFailure(service, error);
  }
}

async function streamOnce<R extends z.ZodType | null, E extends z.ZodType>(
  call: StreamCall<R>,
  options: StreamOptions<E>,
  { env, override }: ServiceConnection,
): Promise<CallEnding<ServiceResponse<R>>> {
  const { definition, request } = call;
  const totalMs = streamTimeoutMs(definition, request.timeoutMs);
  const idleMs = idleTimeoutMs(options.idleTimeoutMs);
  const requestId = randomUUID();
  const watch = watchStream(call.signal, { totalMs, idleMs });
  const { signal } = watch;

  try {
    const prepared = prepareRequest({ ...call, signal }, env);
    const sending = {
      signed: signRequest(prepared, requestId),
      limits: outboundLimits(definition, totalMs),
      override,
    };
    const receiveEvent = eventReceiver(options, signal, {
      service: definition.id,
      path: request.path,
      requestId,
    });
    const result = await sendStream(call, sending, watch, receiveEvent);
    return { result, attempts: 1, requestId };
  } finally {
    watch.end();
  }
}

export function streamService<R extends z.ZodType | null, E extends z.ZodType>(
  call: StreamCall<R>,
  options: StreamOptions<E>,
): Promise<ServiceResponse<R>> {
  return runServiceCall(call, (_call, connection) =>
    streamOnce(call, options, connection),
  );
}
