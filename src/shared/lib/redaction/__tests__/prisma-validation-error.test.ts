// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { errorTextWithoutArguments } from "@/shared/lib/redaction/prisma-validation-error";

const FRAMES =
  "    at throwValidationException (/app/node_modules/@prisma/client/runtime/client.js:46:9)\n    at async findKey (/app/src/find-key.ts:12:5)";
const REMOVED_STACK_HEAD =
  "PrismaClientValidationError: Prisma validation error, details removed";

function textOf(message: string, stack?: string) {
  const error = new Error(message);
  error.name = "PrismaClientValidationError";
  error.stack = stack ?? `PrismaClientValidationError: ${message}\n${FRAMES}`;
  return errorTextWithoutArguments(error);
}

const withReason = (reason: string) =>
  `\nInvalid \`prisma.apiKey.findFirst()\` invocation:\n\n{\n  where: {\n    name: "abc123"\n  }\n}\n\n${reason}`;

const CALL = "Invalid `prisma.apiKey.findFirst()` invocation: ";
const REASON = "Argument `name` is missing.";

describe("a known reason", () => {
  it.each([
    "Unknown argument `nam`.",
    "Unknown argument `nam`. Did you mean `name`?",
    "Unknown argument `nam`. Available options are marked with ?.",
    "Unknown argument `nam`. Did you mean `name`? Available options are marked with ?.",
    "Unknown argument `_ref2`. Available options are marked with ?.",
    "Unknown argument `x`.",
    "Unknown field `nope` for select statement on model `ApiKey`. Available options are marked with ?.",
    "Unknown field `nope` for include statement on model `ApiKey`. Available options are marked with ?.",
    "Unknown field `nope` for omit statement on model `ApiKey`. Available options are marked with ?.",
    "Unknown field `nope` for select statement on model `ApiKey`.",
    "Argument `name` is missing.",
    "Argument `name` must not be null.",
    "Argument `name`: Invalid value provided. Expected String, provided Object.",
    "Argument `name`: Invalid value provided. Expected StringFilter or String, provided Int.",
    "Argument `status`: Invalid value provided. Expected IntNullableFilter, Int or Null, provided String.",
    "Argument `name`: Invalid value provided. Expected String, provided (Int).",
    "Argument `name`: Invalid value provided. Expected String, provided (Int, String).",
    "Argument `hasSome`: Invalid value provided. Expected String or ListStringFieldRefInput, provided (Int, String, Object).",
    "Argument `where` of type SlugWhereUniqueInput needs at least one of `id` arguments. Available options are marked with ?.",
    "Argument `where` of type MemberWhereUniqueInput needs at least one of `id` or `organizationId_userId` arguments. Available options are marked with ?.",
    "Argument `where` of type OrganizationWhereUniqueInput needs at least one of `id`, `slug` or `domain` arguments.",
    "Invalid value for argument `visibility`. Expected UploadVisibility.",
    "Invalid value for argument `visibility`. Expected UploadVisibility or Null.",
    "Invalid value for argument `expiresAt`: input contains invalid characters. Expected ISO-8601 DateTime.",
    "Invalid value for argument `expiresAt`: input is out of range. Expected ISO-8601 DateTime.",
    "Invalid value for argument `expiresAt`: premature end of input. Expected ISO-8601 DateTime.",
    "Invalid value for argument `expiresAt`: Provided Date object is invalid. Expected Date.",
  ])("stays with the call: %s", (reason) => {
    const { name, message, stack } = textOf(withReason(reason));

    expect(name).toBe("PrismaClientValidationError");
    expect(message).toBe(CALL + reason);
    expect(stack).toBe(
      `PrismaClientValidationError: ${CALL}${reason}\n${FRAMES}`,
    );
  });
});

describe("a reason that is almost known", () => {
  it.each([
    "Unknown argument `abc-123`.",
    "Unknown argument `1abc123`.",
    "Unknown argument ``.",
    "Unknown argument `anna@example.com`. Available options are marked with ?.",
    "Unknown argument `x`. abc123. Available options are marked with ?.",
    "Unknown argument `nam`. Did you mean `abc 123`?",
    "Unknown argument `nam`. Did you mean abc123?",
    "Unknown argument `nam`. Did you mean `name`? abc123",
    "Unknown argument `nam`. Available options are abc123.",
    "Unknown field `abc 123` for select statement on model `ApiKey`.",
    "Unknown field `nope` for abc123 statement on model `ApiKey`.",
    "Unknown field `nope` for select statement on model `abc 123`.",
    "Unknown field `nope` for select statement on model `ApiKey`. abc123",
    "Argument `abc 123` is missing.",
    "Argument `name` is missing. abc123",
    "Argument `name` is missing.\nabc123",
    "abc123 Argument `name` is missing.",
    "Argument `abc 123` must not be null.",
    "Argument `name` must not be abc123.",
    "Argument `abc 123`: Invalid value provided. Expected String, provided Int.",
    "Argument `name`: Invalid value abc123 provided. Expected String, provided Int.",
    "Argument `name`: Invalid value provided. Expected String or 5 Main, provided Int.",
    "Argument `name`: Invalid value provided. Expected StringFilter String, provided Int.",
    'Argument `name`: Invalid value provided. Expected String, provided "abc123".',
    "Argument `name`: Invalid value provided. Expected String, provided abc 123.",
    'Argument `name`: Invalid value provided. Expected String, provided (Int, "abc123").',
    "Argument `name`: Invalid value provided. Expected String, provided (Int, abc 123).",
    "Argument `name`: Invalid value provided. Expected String, provided (Int, String.",
    "Argument `abc 123` of type ApiKeyWhereUniqueInput needs at least one of `id` arguments.",
    "Argument `where` of type abc 123 needs at least one of `id` arguments.",
    "Argument `where` of type ApiKeyWhereUniqueInput needs at least one of `id` or `abc 123` arguments.",
    "Argument `where` of type ApiKeyWhereUniqueInput needs at least one of `id` arguments. abc123",
    "Invalid value for argument `abc 123`. Expected UploadVisibility.",
    'Invalid value for argument `visibility`. Expected "abc123".',
    "Invalid value for argument `visibility`: abc123. Expected UploadVisibility.",
    "Invalid value for argument `expiresAt`: input abc123 is out of range. Expected ISO-8601 DateTime.",
    "Invalid value for argument `expiresAt`: input contains invalid characters: abc123. Expected ISO-8601 DateTime.",
    "Invalid value for argument `expiresAt`: premature end of input abc123. Expected ISO-8601 DateTime.",
    "Invalid value for argument `expiresAt`: Provided Date object abc123 is invalid. Expected Date.",
    "Invalid value for argument `expiresAt`: input is out of range. Expected ISO-8601 DateTime. abc123",
    "abc123",
    "",
  ])("is removed: %s", (reason) => {
    const { message, stack } = textOf(withReason(reason));

    expect(message).toBe("Prisma validation error, details removed");
    expect(stack).toBe(`${REMOVED_STACK_HEAD}\n${FRAMES}`);
  });

  test.prop([fc.string(), fc.string()])(
    "is removed for every name with a space in it",
    (start, end) => {
      expect(
        textOf(withReason(`Unknown argument \`${start} ${end}\`.`)).message,
      ).toBe("Prisma validation error, details removed");
    },
  );
});

describe("the header of the message", () => {
  it.each([
    ["with a line before it", `\n${withReason(REASON)}`],
    [
      "of a call with more names",
      `Invalid \`prisma.apiKey.find.first()\` invocation:\n\n${REASON}`,
    ],
    [
      "of a call with fewer names",
      `Invalid \`prisma.findFirst()\` invocation:\n\n${REASON}`,
    ],
    [
      "with a model that is not an identifier",
      `Invalid \`prisma.abc 123.findFirst()\` invocation:\n\n${REASON}`,
    ],
    [
      "with a method that is not an identifier",
      `Invalid \`prisma.apiKey.abc 123()\` invocation:\n\n${REASON}`,
    ],
    [
      "with an argument in the call",
      `Invalid \`prisma.apiKey.findFirst(abc123)\` invocation:\n\n${REASON}`,
    ],
    [
      "with text behind the colon",
      `Invalid \`prisma.apiKey.findFirst()\` invocation: abc123\n\n${REASON}`,
    ],
    [
      "without a colon",
      `Invalid \`prisma.apiKey.findFirst()\` invocation\n\n${REASON}`,
    ],
    [
      "without a blank line before the reason",
      `Invalid \`prisma.apiKey.findFirst()\` invocation:\n${REASON}`,
    ],
    ["missing", REASON],
  ])("%s removes the details", (_name, message) => {
    expect(textOf(message)).toStrictEqual({
      name: "PrismaClientValidationError",
      message: "Prisma validation error, details removed",
      stack: `${REMOVED_STACK_HEAD}\n${FRAMES}`,
    });
  });

  it("in the development format keeps the call and the reason, without the file", () => {
    expect(
      textOf(
        '\nInvalid `prisma.apiKey.findFirst()` invocation in\n/app/src/abc123.ts:7:31\n\n  6 const password = "hunter22";\n→ 7 prisma.apiKey.findFirst({\n      where: {\n        nam: "abc123"\n      }\n    })\n\nUnknown argument `nam`. Did you mean `name`? Available options are marked with ?.',
      ),
    ).toStrictEqual({
      name: "PrismaClientValidationError",
      message:
        "Invalid `prisma.apiKey.findFirst()` invocation: Unknown argument `nam`. Did you mean `name`? Available options are marked with ?.",
      stack: `PrismaClientValidationError: Invalid \`prisma.apiKey.findFirst()\` invocation: Unknown argument \`nam\`. Did you mean \`name\`? Available options are marked with ?.\n${FRAMES}`,
    });
  });

  it("in the development format keeps the reason of a call in a transaction", () => {
    expect(
      textOf(
        '\nInvalid `tx.apiKey.findFirst()` invocation in\n/app/src/find-key.ts:7:31\n\n→ 7 tx.apiKey.findFirst({\n      where: {\n        name: "abc123"\n      }\n    })\n\nArgument `name` is missing.',
      ).message,
    ).toBe(
      "Invalid `tx.apiKey.findFirst()` invocation: Argument `name` is missing.",
    );
  });
});

describe("the stack", () => {
  const MESSAGE = withReason(REASON);
  const SAFE_STACK =
    "PrismaClientValidationError: Invalid `prisma.apiKey.findFirst()` invocation: Argument `name` is missing.";

  it.each([
    [
      "holds another message",
      `PrismaClientValidationError: other "abc123"\n${FRAMES}`,
    ],
    ["has only frames", FRAMES],
    ["has no frames", `PrismaClientValidationError: ${MESSAGE}`],
    [
      "has more text behind the message",
      `PrismaClientValidationError: ${MESSAGE} abc123\n${FRAMES}`,
    ],
    [
      "has another line behind the message",
      `PrismaClientValidationError: ${MESSAGE}\nabc123\n${FRAMES}`,
    ],
    [
      "has more text before the message",
      `PrismaClientValidationError: abc123 ${MESSAGE}\n${FRAMES}`,
    ],
    ["is empty", ""],
  ])("that %s keeps no frames", (_name, stack) => {
    expect(textOf(MESSAGE, stack).stack).toBe(SAFE_STACK);
  });

  it("that is missing stays missing", () => {
    const error = new Error(MESSAGE);
    error.name = "PrismaClientValidationError";
    error.stack = undefined;

    expect(errorTextWithoutArguments(error)).toStrictEqual({
      name: "PrismaClientValidationError",
      message: CALL + REASON,
      stack: undefined,
    });
  });
});

describe("an error with another name", () => {
  it.each(["PrismaClientKnownRequestError", "Error", ""])(
    "%j is unchanged",
    (name) => {
      const error = new Error(withReason(REASON));
      error.name = name;
      error.stack = "abc123";

      expect(errorTextWithoutArguments(error)).toStrictEqual({
        name,
        message:
          '\nInvalid `prisma.apiKey.findFirst()` invocation:\n\n{\n  where: {\n    name: "abc123"\n  }\n}\n\nArgument `name` is missing.',
        stack: "abc123",
      });
    },
  );
});
