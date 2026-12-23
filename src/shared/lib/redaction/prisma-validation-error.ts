export type ErrorText = {
  name: string;
  message: string;
  stack: string | undefined;
};

const VALIDATION_ERROR_NAME = "PrismaClientValidationError";
const DETAILS_REMOVED = "Prisma validation error, details removed";
const PARAGRAPH_BREAK = "\n\n";
const FIRST_FRAME = "\n    at ";

const IDENTIFIER = "[A-Za-z_]\\w*";
const QUOTED_NAME = `\`${IDENTIFIER}\``;
const QUOTED_NAMES = `${QUOTED_NAME}(?:(?:, | or )${QUOTED_NAME})*`;
const TYPES = `${IDENTIFIER}(?:(?:, | or )${IDENTIFIER})*`;
const OPTIONS_HINT = "(?: Available options are marked with \\?\\.)?";
const DATE_PROBLEM =
  "input contains invalid characters|input is out of range|premature end of input|Provided Date object is invalid";

const HEADER = new RegExp(
  `^\\n?(Invalid \`${IDENTIFIER}\\.${IDENTIFIER}\\.${IDENTIFIER}\\(\\)\` invocation)(?::| in\\n[^\\n]+)\\n`,
);

// WHY: Prisma can print a value or a key of the request body in the reason, so only whole
// sentences known to hold nothing but names of the schema or identifiers are kept.
const KNOWN_REASON = new RegExp(
  `^(?:${[
    `Unknown argument ${QUOTED_NAME}\\.(?: Did you mean ${QUOTED_NAME}\\?)?${OPTIONS_HINT}`,
    `Unknown field ${QUOTED_NAME} for (?:select|include|omit) statement on model ${QUOTED_NAME}\\.${OPTIONS_HINT}`,
    `Argument ${QUOTED_NAME} (?:is missing|must not be null)\\.`,
    `Argument ${QUOTED_NAME}: Invalid value provided\\. Expected ${TYPES}, provided (?:${IDENTIFIER}|\\(${TYPES}\\))\\.`,
    `Argument ${QUOTED_NAME} of type ${IDENTIFIER} needs at least one of ${QUOTED_NAMES} arguments\\.${OPTIONS_HINT}`,
    `Invalid value for argument ${QUOTED_NAME}(?:: (?:${DATE_PROBLEM}))?\\. Expected (?:${TYPES}|ISO-8601 DateTime)\\.`,
  ].join("|")})$`,
);

function withoutArguments(message: string): string {
  const header = HEADER.exec(message);
  const reason = message.slice(
    message.lastIndexOf(PARAGRAPH_BREAK) + PARAGRAPH_BREAK.length,
  );
  return header !== null && KNOWN_REASON.test(reason)
    ? `${header[1]}: ${reason}`
    : DETAILS_REMOVED;
}

// WHY: a key of the arguments can look like a stack frame, so frames are taken only from behind
// the exact message; a stack that does not hold it loses its frames.
function framesAfter(message: string, stack: string): string {
  const messageStart = stack.indexOf(": ") + 2;
  return stack.startsWith(`${message}${FIRST_FRAME}`, messageStart)
    ? stack.slice(messageStart + message.length)
    : "";
}

export function errorTextWithoutArguments(error: Error): ErrorText {
  const { name, message, stack } = error;
  if (name !== VALIDATION_ERROR_NAME) {
    return { name, message, stack };
  }
  const safeMessage = withoutArguments(message);
  return {
    name,
    message: safeMessage,
    stack:
      stack === undefined
        ? undefined
        : `${name}: ${safeMessage}${framesAfter(message, stack)}`,
  };
}
