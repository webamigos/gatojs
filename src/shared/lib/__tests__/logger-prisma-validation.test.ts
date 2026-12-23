// @vitest-environment node
import { inspect } from "node:util";
import { PrismaPg } from "@prisma/adapter-pg";
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { logger, redactLogEntry } from "@/shared/lib/logger";

const VALIDATION_ERROR = "PrismaClientValidationError";
const DETAILS_REMOVED = "Prisma validation error, details removed";
const FRAMES =
  "    at throwValidationException (/app/node_modules/@prisma/client/src/runtime/core/errorRendering/throwValidationException.ts:46:9)\n    at async findKey (/app/src/features/api-keys/services/find-key.ts:12:5)";

const PLAN_MESSAGE =
  'Invalid `prisma.apiKey.findUnique()` invocation:\n\n{\n where: {\n keyHash: "abc123"\n }\n}\n\nUnknown argument `keyHash`.';
const PLAN_REDUCED =
  "Invalid `prisma.apiKey.findUnique()` invocation: Unknown argument `keyHash`.";

const UNKNOWN_ARGUMENT =
  '\nInvalid `prisma.apiKey.findUnique()` invocation:\n\n{\n  where: {\n    keyHash: "abc123",\n    ~~~~~~~\n?   id?: String,\n?   hashedKey?: String,\n?   createdBy?: UserNullableScalarRelationFilter | UserWhereInput | Null\n  }\n}\n\nUnknown argument `keyHash`. Available options are marked with ?.';
const WRONG_TYPE_IN_BODY =
  '\nInvalid `prisma.apiKey.create()` invocation:\n\n{\n  data: {\n    organizationId: "0190a000-0000-7000-8000-000000000001",\n    name: {\n      first: "Anna"\n    },\n    ~~~~~~~~~~~~~~~\n    displayPrefix: "x",\n    hashedKey: "abc123"\n  }\n}\n\nArgument `name`: Invalid value provided. Expected String, provided Object.';
const MISSING_ARGUMENT =
  '\nInvalid `prisma.apiKey.create()` invocation:\n\n{\n  data: {\n    organizationId: "0190a000-0000-7000-8000-000000000001",\n    name: "abc123",\n+   displayPrefix: String\n  }\n}\n\nArgument `displayPrefix` is missing.';
const INVALID_DATE =
  '\nInvalid `prisma.apiKey.findFirst()` invocation:\n\n{\n  where: {\n    expiresAt: "abc123"\n               ~~~~~~~~\n  }\n}\n\nInvalid value for argument `expiresAt`: input contains invalid characters. Expected ISO-8601 DateTime.';
const INVALID_ENUM =
  '\nInvalid `prisma.upload.findFirst()` invocation:\n\n{\n  where: {\n    visibility: "abc123"\n                ~~~~~~~~\n  }\n}\n\nInvalid value for argument `visibility`. Expected UploadVisibility.';
const INCOMPLETE_WHERE =
  '\nInvalid `prisma.apiKey.findUnique()` invocation:\n\n{\n  where: {\n    hashedKey: undefined,\n    name: "abc123",\n?   id?: String\n  }\n}\n\nArgument `where` of type ApiKeyWhereUniqueInput needs at least one of `id` or `hashedKey` arguments. Available options are marked with ?.';

const VALUE_IN_THE_LAST_PARAGRAPH =
  '\nInvalid `prisma.apiKey.findMany()` invocation:\n\n{\n  where: {\n    name: "abc123"\n  },\n  take: 1e+40\n        ~~~~~\n}\n\nUnable to fit value 1e+40 into a 64-bit signed integer for field `take`';
const FREE_TEXT_KEY =
  '\nInvalid `prisma.apiKey.create()` invocation:\n\n{\n  data: {\n    name: "n",\n    Anna Nowak, 5 Main Street: 1,\n    ~~~~~~~~~~~~~~~~~~~~~~~~~\n?   id?: String\n  }\n}\n\nUnknown argument `Anna Nowak, 5 Main Street`. Available options are marked with ?.';
const KEY_WITH_A_BLANK_LINE =
  '\nInvalid `prisma.apiKey.create()` invocation:\n\n{\n  data: {\n    name: "n",\n    x\n\nabc123: 1,\n    ~~~~~~~~~\n?   id?: String\n  }\n}\n\nUnknown argument `x\n\nabc123`. Available options are marked with ?.';
const KEY_LIKE_A_STACK_FRAME =
  '\nInvalid `prisma.apiKey.create()` invocation:\n\n{\n  data: {\n    name: "n",\n    x\n    at abc123 (a.ts:1:1): 1,\n    ~~~~~~~~~~~~~~~~~~~~~~~~~~\n?   id?: String\n  }\n}\n\nUnknown argument `x\n    at abc123 (a.ts:1:1)`. Available options are marked with ?.';

const DEVELOPMENT_FORMAT =
  '\nInvalid `prisma.apiKey.findUnique()` invocation in\n/app/src/find-key.ts:7:31\n\n  4 const password = "hunter22";\n  5 \n  6 export const findKey = () =>\n→ 7   prisma.apiKey.findUnique({\n        where: {\n          keyHash: "abc123",\n          ~~~~~~~\n      ?   id?: String\n        }\n      })\n\nUnknown argument `keyHash`. Available options are marked with ?.';

function errorOf(name: string, message: string, cause?: unknown): Error {
  const error = new Error(message, cause === undefined ? undefined : { cause });
  error.name = name;
  error.stack = `${name}: ${message}\n${FRAMES}`;
  return error;
}

const validationError = (message: string, cause?: unknown) =>
  errorOf(VALIDATION_ERROR, message, cause);

function logged(error: Error): Error {
  return redactLogEntry("failed", { error }).attributes?.error as Error;
}

describe("a Prisma validation error in the log", () => {
  it("keeps the call and the reason, without the arguments", () => {
    const result = logged(validationError(PLAN_MESSAGE));

    expect(result.name).toBe("PrismaClientValidationError");
    expect(result.message).toBe(PLAN_REDUCED);
    expect(result.stack).not.toContain("abc123");
    expect(result.stack?.endsWith(`\n${FRAMES}`)).toBe(true);
  });

  it.each([
    [
      "an unknown argument",
      UNKNOWN_ARGUMENT,
      "Invalid `prisma.apiKey.findUnique()` invocation: Unknown argument `keyHash`. Available options are marked with ?.",
    ],
    [
      "a wrong type in the body of a create",
      WRONG_TYPE_IN_BODY,
      "Invalid `prisma.apiKey.create()` invocation: Argument `name`: Invalid value provided. Expected String, provided Object.",
    ],
    [
      "a missing argument",
      MISSING_ARGUMENT,
      "Invalid `prisma.apiKey.create()` invocation: Argument `displayPrefix` is missing.",
    ],
    [
      "an invalid date",
      INVALID_DATE,
      "Invalid `prisma.apiKey.findFirst()` invocation: Invalid value for argument `expiresAt`: input contains invalid characters. Expected ISO-8601 DateTime.",
    ],
    [
      "a value outside an enum",
      INVALID_ENUM,
      "Invalid `prisma.upload.findFirst()` invocation: Invalid value for argument `visibility`. Expected UploadVisibility.",
    ],
    [
      "a where without a unique field",
      INCOMPLETE_WHERE,
      "Invalid `prisma.apiKey.findUnique()` invocation: Argument `where` of type ApiKeyWhereUniqueInput needs at least one of `id` or `hashedKey` arguments. Available options are marked with ?.",
    ],
  ])("keeps the reason of %s", (_name, message, expected) => {
    const result = logged(validationError(message));

    expect(result.message).toBe(expected);
    expect(result.stack).not.toContain("abc123");
    expect(result.stack).not.toContain("Anna");
    expect(result.stack?.endsWith(`\n${FRAMES}`)).toBe(true);
  });

  it("keeps the stack frames when the arguments are longer than the log's limit", () => {
    const result = logged(
      validationError(PLAN_MESSAGE.replace("abc123", "abc123".repeat(1000))),
    );

    expect(result.message).toBe(PLAN_REDUCED);
    expect(result.stack).not.toContain("abc123");
    expect(result.stack?.endsWith(`\n${FRAMES}`)).toBe(true);
  });

  it("without a stack stays without one", () => {
    const error = validationError(PLAN_MESSAGE);
    error.stack = undefined;

    const result = logged(error);

    expect(result.message).toBe(PLAN_REDUCED);
    expect(result.stack).toBeUndefined();
  });

  it("does not show arguments that only the stack still has", () => {
    const error = validationError(PLAN_MESSAGE);
    error.message = "The key was not found";

    const result = logged(error);

    expect(result.message).toBe(DETAILS_REMOVED);
    expect(result.stack).toBe(
      "PrismaClientValidationError: Prisma validation error, details removed",
    );
  });

  test.prop([fc.string()])(
    "shows no argument value, whatever it contains",
    (tail) => {
      const value = JSON.stringify(`abc123${tail}`);
      const result = logged(
        validationError(
          `\nInvalid \`prisma.user.create()\` invocation:\n\n{\n  data: {\n    name: ${value},\n    email: 5\n           ~\n  }\n}\n\nArgument \`email\`: Invalid value provided. Expected String, provided Int.`,
        ),
      );

      expect(result.message).toBe(
        "Invalid `prisma.user.create()` invocation: Argument `email`: Invalid value provided. Expected String, provided Int.",
      );
      expect(result.stack).not.toContain("abc123");
      expect(result.stack?.endsWith(`\n${FRAMES}`)).toBe(true);
    },
  );
});

describe("a Prisma validation error of another shape", () => {
  it.each([
    ["without paragraphs", 'keyHash "abc123" is not allowed'],
    ["that is empty", ""],
    ["with a header only", "Invalid `prisma.apiKey.findUnique()` invocation:"],
    [
      "that ends with the arguments",
      'Invalid `prisma.apiKey.findUnique()` invocation:\n\n{\n where: {\n keyHash: "abc123"\n }\n}',
    ],
    [
      "without a header",
      '{\n where: {\n keyHash: "abc123"\n }\n}\n\nUnknown argument `keyHash`.',
    ],
    [
      "with a value before the header",
      'abc123 Invalid `prisma.apiKey.findUnique()` invocation:\n\n{\n where: {\n keyHash: "abc123"\n }\n}\n\nUnknown argument `keyHash`.',
    ],
    [
      "with a value in the header",
      'Invalid `prisma.apiKey.findUnique("abc123")` invocation:\n\n{\n where: {\n keyHash: "abc123"\n }\n}\n\nUnknown argument `keyHash`.',
    ],
    ["whose reason prints a value", VALUE_IN_THE_LAST_PARAGRAPH],
    ["whose reason prints a key of free text", FREE_TEXT_KEY],
    ["whose reason prints a key with a blank line", KEY_WITH_A_BLANK_LINE],
    ["whose reason prints a key like a stack frame", KEY_LIKE_A_STACK_FRAME],
  ])("%s has its details removed", (_name, message) => {
    const result = logged(validationError(message));

    expect(result.name).toBe("PrismaClientValidationError");
    expect(result.message).toBe("Prisma validation error, details removed");
    expect(result.stack).not.toContain("abc123");
    expect(result.stack).not.toContain("1e+40");
    expect(result.stack).not.toContain("Anna");
    expect(result.stack?.endsWith(`\n${FRAMES}`)).toBe(true);
  });

  it("in the development format keeps the reason, without the arguments and the source code", () => {
    const result = logged(validationError(DEVELOPMENT_FORMAT));

    expect(result.message).toBe(
      "Invalid `prisma.apiKey.findUnique()` invocation: Unknown argument `keyHash`. Available options are marked with ?.",
    );
    expect(result.stack).not.toContain("abc123");
    expect(result.stack).not.toContain("hunter22");
    expect(result.stack?.endsWith(`\n${FRAMES}`)).toBe(true);
  });
});

describe("a Prisma validation error inside another value", () => {
  it.each([
    ["the cause", (cause: Error) => logged(new Error("Job failed", { cause }))],
    [
      "the cause of the cause",
      (cause: Error) =>
        logged(
          new Error("Outer", { cause: new Error("Job failed", { cause }) }),
        ).cause as Error | undefined,
    ],
    [
      "the cause of a validation error",
      (cause: Error) => logged(validationError(PLAN_MESSAGE, cause)),
    ],
  ])("as %s has no arguments", (_name, log) => {
    const cause = log(validationError(MISSING_ARGUMENT))?.cause as Error;

    expect(cause).toBeInstanceOf(Error);
    expect(cause.name).toBe("PrismaClientValidationError");
    expect(cause.message).toBe(
      "Invalid `prisma.apiKey.create()` invocation: Argument `displayPrefix` is missing.",
    );
    expect(cause.stack).not.toContain("abc123");
    expect(cause.stack?.endsWith(`\n${FRAMES}`)).toBe(true);
  });

  it("does not change the message of the error around it", () => {
    expect(
      logged(new Error("Job failed", { cause: validationError(PLAN_MESSAGE) }))
        .message,
    ).toBe("Job failed");
  });

  it.each([
    ["an error", new Error("password=hunter22")],
    ["an object", { password: "hunter22" }],
    ["a text", "password=hunter22"],
  ])("a cause that is %s shows no secret", (_name, cause) => {
    expect(
      inspect(logged(new Error("Job failed", { cause })), { depth: null }),
    ).not.toContain("hunter22");
  });

  it("logs an error that is its own cause", () => {
    const error = validationError(PLAN_MESSAGE);
    error.cause = error;

    const entry = redactLogEntry("failed", { error });

    expect(entry.message).toBe("failed");
    expect((entry.attributes?.error as Error).message).toBe(PLAN_REDUCED);
  });

  it("in an object or a list has no arguments", () => {
    expect(
      redactLogEntry("failed", {
        job: { error: validationError(PLAN_MESSAGE) },
        errors: [validationError('keyHash "abc123" is not allowed')],
      }).attributes,
    ).toStrictEqual({
      job: {
        error: {
          name: "PrismaClientValidationError",
          message:
            "Invalid `prisma.apiKey.findUnique()` invocation: Unknown argument `keyHash`.",
        },
      },
      errors: [
        {
          name: "PrismaClientValidationError",
          message: "Prisma validation error, details removed",
        },
      ],
    });
  });
});

describe("the cause of an error in the log", () => {
  const loggedCause = (cause: unknown) =>
    logged(new Error("Job failed", { cause })).cause;

  function causesOf(error: Error): unknown[] {
    const causes: unknown[] = [];
    let current: unknown = error;
    while (current instanceof Error && "cause" in current) {
      current = current.cause;
      causes.push(current instanceof Error ? current.message : current);
    }
    return causes;
  }

  const nested = (...messages: string[]) =>
    messages.reduceRight<Error | undefined>(
      (cause, message) =>
        new Error(message, cause === undefined ? undefined : { cause }),
      undefined,
    ) as Error;

  it("is followed six levels deep", () => {
    expect(
      causesOf(logged(nested("0", "1", "2", "3", "4", "5", "6"))),
    ).toStrictEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("is cut at the seventh level", () => {
    expect(
      causesOf(logged(nested("0", "1", "2", "3", "4", "5", "6", "7", "8"))),
    ).toStrictEqual(["1", "2", "3", "4", "5", "6", "[MAX_DEPTH]"]);
  });

  it("is marked when an error is its own cause", () => {
    const error = new Error("Job failed");
    error.cause = error;

    expect(causesOf(logged(error))).toStrictEqual(["[Circular]"]);
  });

  it("is marked when two errors cause each other", () => {
    const first = validationError(PLAN_MESSAGE);
    const second = new Error("Second", { cause: first });
    first.cause = second;

    expect(causesOf(logged(first))).toStrictEqual(["Second", "[Circular]"]);
  });

  it("is marked when a deeper cause repeats", () => {
    const first = new Error("First");
    const second = new Error("Second", { cause: first });
    first.cause = second;

    expect(causesOf(logged(new Error("Outer", { cause: first })))).toEqual([
      "First",
      "Second",
      "[Circular]",
    ]);
  });

  it("over the size limit is cut, and the error around it stays", () => {
    const large = Object.fromEntries(
      Array.from({ length: 20 }, (_item, index) => [
        `field${index}`,
        "x".repeat(2000),
      ]),
    );
    const result = logged(new Error("Job failed", { cause: large }));

    expect(result.message).toBe("Job failed");
    expect(result.cause).toBe("[TRUNCATED]");
  });

  it("under the size limit stays whole", () => {
    expect(loggedCause({ code: "E1", tries: 3 })).toStrictEqual({
      code: "E1",
      tries: 3,
    });
  });

  it.each([
    [
      "an object with a secret",
      { password: "hunter22", id: "u1" },
      { password: "[REDACTED]", id: "u1" },
    ],
    ["a text with a secret", "password=hunter22", "password=[REDACTED]"],
    ["null", null, null],
    ["a number", 0, 0],
  ])("that is %s is logged redacted", (_name, cause, expected) => {
    expect(loggedCause(cause)).toStrictEqual(expected);
  });

  it("that is an object with a validation error has no arguments", () => {
    expect(loggedCause({ error: validationError(PLAN_MESSAGE) })).toStrictEqual(
      {
        error: {
          name: "PrismaClientValidationError",
          message:
            "Invalid `prisma.apiKey.findUnique()` invocation: Unknown argument `keyHash`.",
        },
      },
    );
  });

  it("that is an error with a secret is logged redacted", () => {
    const cause = loggedCause(new TypeError("password=hunter22")) as Error;

    expect(cause).toBeInstanceOf(TypeError);
    expect(cause.message).toBe("password=[REDACTED]");
    expect(cause.stack).not.toContain("hunter22");
  });

  it("is not invented for an error without one", () => {
    expect("cause" in logged(new Error("Job failed"))).toBe(false);
  });

  it("is not enumerable, as on a native error", () => {
    expect(
      Object.keys(logged(new Error("Job failed", { cause: "x" }))),
    ).not.toContain("cause");
  });
});

describe("every other error in the log", () => {
  it.each([
    [
      "PrismaClientKnownRequestError",
      "\nInvalid `prisma.apiKey.create()` invocation:\n\n\nUnique constraint failed on the fields: (`hashed_key`)",
    ],
    [
      "PrismaClientUnknownRequestError",
      "\nInvalid `prisma.apiKey.findMany()` invocation:\n\n\nCould not convert argument value to ArgumentValue.",
    ],
    [
      "PrismaClientInitializationError",
      "Can't reach database server at 127.0.0.1:1",
    ],
    ["Error", PLAN_MESSAGE],
    ["ValidationError", PLAN_MESSAGE],
  ])("%s keeps its message and its stack", (name, message) => {
    const result = logged(errorOf(name, message));

    expect(result.name).toBe(name);
    expect(result.message).toBe(message);
    expect(result.stack).toBe(`${name}: ${message}\n${FRAMES}`);
  });
});

describe("the installed Prisma client", () => {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: "postgresql://nobody@127.0.0.1:1/none",
    }),
    errorFormat: "minimal",
  });
  const refused = async (id: unknown) => {
    try {
      await prisma.user.findUnique({ where: { id: id as string } });
    } catch (error) {
      return error as Error;
    }
    throw new Error("Prisma accepted the argument");
  };

  it("still throws the shape the logger knows, with the value in it", async () => {
    const error = await refused({ first: "abc123" });

    expect(error.message).toBe(
      '\nInvalid `prisma.user.findUnique()` invocation:\n\n{\n  where: {\n    id: {\n      first: "abc123"\n    }\n    ~~~~~~~~~~~~~~~~~\n  }\n}\n\nArgument `id`: Invalid value provided. Expected String, provided Object.',
    );
    expect(error.stack).toContain("abc123");
  });

  it("throws an error whose value never reaches the log", async () => {
    const result = logged(await refused({ first: "abc123" }));

    expect(result.name).toBe("PrismaClientValidationError");
    expect(result.message).toBe(
      "Invalid `prisma.user.findUnique()` invocation: Argument `id`: Invalid value provided. Expected String, provided Object.",
    );
    expect(result.stack).not.toContain("abc123");
    expect(result.stack).toMatch(/\n {4}at .+@prisma\/client\/.+:\d+:\d+\)/);
  });
});

describe("the outputs of the logger", () => {
  beforeEach(() => {
    vi.stubEnv("LOG_LEVEL", "info");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("write a JSON line without the arguments", () => {
    vi.stubEnv("LOG_FORMAT", "json");
    const stdout = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    logger.error("failed", { error: validationError(PLAN_MESSAGE) });

    const text = String(stdout.mock.calls[0][0]);
    expect(JSON.parse(text)["error.message"]).toBe(PLAN_REDUCED);
    expect(text).not.toContain("abc123");
  });

  it("print to the console without the arguments, also of a cause", () => {
    vi.stubEnv("LOG_FORMAT", "pretty");
    const print = vi.spyOn(console, "error").mockImplementation(() => {});

    logger.error("failed", {
      error: new Error("Job failed", { cause: validationError(PLAN_MESSAGE) }),
    });

    const text = inspect(print.mock.calls[0], { depth: null });
    expect(text).toContain(
      "Invalid `prisma.apiKey.findUnique()` invocation: Unknown argument `keyHash`.",
    );
    expect(text).not.toContain("abc123");
  });
});
