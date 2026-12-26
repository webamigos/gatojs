import {
  SafeFetchError,
  type SafeFetchErrorCode,
} from "@/shared/lib/outbound/safe-fetch-error";
import type {
  OutboundAnswer,
  OutboundMethod,
  OutboundRequest,
} from "@/shared/lib/outbound/transport";
import { verifyWebhook } from "@/shared/lib/signing/webhook-signature";
import type { ServiceContext } from "./caller-context";
import type { ExternalService } from "./define-external-service";
import { canonicalText } from "./signed-request";
import {
  removeTransportOverride,
  setTransportOverride,
  transportOverrideFor,
  type OverriddenCall,
  type TransportOverride,
} from "./transport-override";

const FAKE_ENV = {
  url: "http://service.test",
  secret: "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=",
};

export type ServiceAnswer =
  | {
      status: number;
      json?: unknown;
      text?: string;
      headers?: Record<string, string>;
    }
  | {
      status: number;
      lines: readonly (string | object)[];
      headers?: Record<string, string>;
    }
  | { failure: SafeFetchErrorCode };

export interface RecordedServiceCall {
  method: OutboundMethod;
  path: string;
  params: Record<string, string>;
  query: Record<string, string[]>;
  body: unknown;
  idempotencyKey: string | null;
  context: ServiceContext;
}

type AnswerSource =
  ServiceAnswer | ((call: RecordedServiceCall) => ServiceAnswer);

export interface ServiceFake {
  on(method: OutboundMethod, path: string, answer: AnswerSource): void;
  readonly calls: readonly RecordedServiceCall[];
  clear(): void;
  restore(): void;
}

function idempotencyKeyOf({ headers }: OutboundRequest): string | null {
  return headers["idempotency-key"] ?? null;
}

function isSigned(signed: OutboundRequest): boolean {
  const { url, method, headers, body } = signed;

  return verifyWebhook({
    secrets: [FAKE_ENV.secret],
    headers,
    body: canonicalText({
      method,
      pathAndQuery: `${url.pathname}${url.search}`,
      context: String(headers["gato-context"]),
      idempotencyKey: idempotencyKeyOf(signed),
      body,
    }),
  }).ok;
}

function recordedCall(
  signed: OutboundRequest,
  { context, request }: OverriddenCall,
): RecordedServiceCall {
  const { method, body } = signed;
  const { searchParams } = signed.url;

  return {
    method,
    path: request.path,
    params: Object.fromEntries(
      Object.entries(request.params ?? {}).map(([name, value]) => [
        name,
        String(value),
      ]),
    ),
    query: Object.fromEntries(
      [...searchParams.keys()].map((name) => [name, searchParams.getAll(name)]),
    ),
    body: body === undefined ? undefined : JSON.parse(body),
    idempotencyKey: idempotencyKeyOf(signed),
    context,
  };
}

function bodyText(
  answer: Exclude<ServiceAnswer, { failure: SafeFetchErrorCode }>,
): string | undefined {
  if ("lines" in answer) {
    return answer.lines
      .map((line) => (typeof line === "string" ? line : JSON.stringify(line)))
      .map((line) => `${line}\n`)
      .join("");
  }

  return answer.text ?? JSON.stringify(answer.json);
}

function outboundAnswer(
  answer: ServiceAnswer,
): OutboundAnswer | SafeFetchError {
  if ("failure" in answer) {
    return new SafeFetchError(answer.failure);
  }

  const { status, headers } = answer;
  const text = bodyText(answer);

  return {
    status,
    headers: Object.fromEntries(
      Object.entries(headers ?? {}).map(([name, value]) => [
        name.toLowerCase(),
        value,
      ]),
    ),
    body: text === undefined ? Buffer.alloc(0) : Buffer.from(text),
  };
}

export function fakeExternalService({ id }: ExternalService): ServiceFake {
  if (transportOverrideFor(id) !== undefined) {
    throw new Error(`a fake for ${id} is already active`);
  }

  const answers = new Map<string, AnswerSource>();
  const calls: RecordedServiceCall[] = [];
  const problems: unknown[] = [];

  const answerTo = (signed: OutboundRequest, overridden: OverriddenCall) => {
    if (!isSigned(signed)) {
      throw new Error(`fake ${id}: the signature does not verify`);
    }

    const call = recordedCall(signed, overridden);
    calls.push(call);

    const operation = `${call.method} ${call.path}`;
    const answer = answers.get(operation);
    if (answer === undefined) {
      throw new Error(`fake ${id}: no answer for ${operation}`);
    }

    return outboundAnswer(typeof answer === "function" ? answer(call) : answer);
  };

  const override: TransportOverride = {
    env: FAKE_ENV,
    send(signed, overridden) {
      signed.signal?.throwIfAborted();

      try {
        return answerTo(signed, overridden);
      } catch (error) {
        problems.push(error);
        throw error;
      }
    },
  };
  setTransportOverride(id, override);

  return {
    calls,
    on(method, path, answer) {
      answers.set(`${method} ${path}`, answer);
    },
    clear() {
      calls.length = 0;
    },
    restore() {
      removeTransportOverride(id, override);

      const unreported = problems.splice(0);
      if (unreported.length > 0) {
        throw unreported[0];
      }
    },
  };
}
