import { Prisma } from "@/generated/prisma/client";
import { isModuleCodeShape } from "@/shared/lib/commands/error-code-shape";
import { errorNameOf } from "@/shared/lib/error-name";
import { DomainError } from "@/shared/utils/error-handling";

const CODE_SEPARATOR = ".";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasErrorMessage(
  code: string,
  messages: Record<string, unknown>,
): boolean {
  const separator = code.indexOf(CODE_SEPARATOR);
  const namespace = messages[code.slice(0, separator)];
  if (!isObject(namespace) || !isObject(namespace.errors)) {
    return false;
  }
  return typeof namespace.errors[code.slice(separator + 1)] === "string";
}

// WHY: a code can hold a value of the row, so only a code with a message
// in its module's `errors` is shown next to the name.
export function importErrorName(
  error: unknown,
  messages: Record<string, unknown>,
): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return `${error.name} ${error.code}`;
  }
  if (
    error instanceof DomainError &&
    error.code !== undefined &&
    isModuleCodeShape(error.code) &&
    hasErrorMessage(error.code, messages)
  ) {
    return `${error.name} ${error.code}`;
  }
  return errorNameOf(error);
}
