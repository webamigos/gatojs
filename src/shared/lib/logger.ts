import { createLogger, type LogAttributes } from "@gatojs/observability";

export {
  defineLogSink,
  type LogRecord,
  type LogSink,
} from "@gatojs/observability";
import { project } from "@/shared/config/project";
import {
  capEntryBytes,
  REDACTED,
  REDACTION_LIMITS,
  redact,
  secretValuesFromEnv,
  type RedactOptions,
} from "@/shared/lib/redaction/redact";
import { errorTextWithoutArguments } from "@/shared/lib/redaction/prisma-validation-error";
import { isRedactedKey } from "@/shared/lib/redaction/sensitive-keys";

type LogRedactionState = { keys: readonly string[] };

type RedactedLogEntry = {
  message: string;
  attributes: LogAttributes | undefined;
};

const REDACTION_STATE = Symbol.for("gatojs.log-redaction");

const REDACTION_FAILED: RedactedLogEntry = {
  message: "[REDACTION_FAILED]",
  attributes: undefined,
};

const sharedState = globalThis as {
  [REDACTION_STATE]?: LogRedactionState;
};

let secretValues: Map<string, string> | undefined;

export function configureLogRedaction(options: {
  keys: readonly string[];
}): void {
  sharedState[REDACTION_STATE] = { keys: [...options.keys] };
}

function currentOptions(): RedactOptions {
  secretValues ??= secretValuesFromEnv(process.env);
  return {
    secretValues,
    maskEmails: true,
    sensitiveKeys: sharedState[REDACTION_STATE]?.keys,
  };
}

function redactCause(
  cause: unknown,
  options: RedactOptions,
  outerErrors: readonly Error[],
): unknown {
  if (!(cause instanceof Error)) {
    return redact(cause, options);
  }
  if (outerErrors.includes(cause)) {
    return "[Circular]";
  }
  return outerErrors.length > REDACTION_LIMITS.maxDepth
    ? "[MAX_DEPTH]"
    : redactError(cause, options, outerErrors);
}

function redactError(
  error: Error,
  options: RedactOptions,
  outerErrors: readonly Error[] = [],
): Error {
  const { name, message, stack } = errorTextWithoutArguments(error);
  const copy: Error = Object.create(Object.getPrototypeOf(error));
  copy.name = name;
  copy.message = redact(message, options) as string;
  copy.stack = redact(stack, options) as string | undefined;
  if (error.cause !== undefined) {
    // WHY: a cause is not enumerable on a native error either; it has its own size limit, so a
    // large one does not replace the whole error with "[TRUNCATED]".
    Object.defineProperty(copy, "cause", {
      value: capEntryBytes(
        redactCause(error.cause, options, [...outerErrors, error]),
      ),
    });
  }
  return copy;
}

function redactAttribute(
  key: string,
  value: unknown,
  options: RedactOptions,
): unknown {
  if (isRedactedKey(key, options.sensitiveKeys)) {
    return REDACTED;
  }
  return value instanceof Error
    ? redactError(value, options)
    : redact(value, options);
}

function redactAttributes(
  attributes: LogAttributes,
  options: RedactOptions,
): LogAttributes {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [
      key,
      capEntryBytes(redactAttribute(key, value, options)),
    ]),
  );
}

export function redactLogEntry(
  message: string,
  attributes: LogAttributes | undefined,
): RedactedLogEntry {
  try {
    const options = currentOptions();
    return {
      message: redact(message, options) as string,
      attributes:
        attributes === undefined
          ? undefined
          : redactAttributes(attributes, options),
    };
  } catch {
    return REDACTION_FAILED;
  }
}

export const logger = createLogger(project.slug, { redact: redactLogEntry });
