import { Prisma } from "@/generated/prisma/client";
import { isModuleCodeShape } from "@/shared/lib/commands/error-code-shape";
import { errorNameOf } from "@/shared/lib/error-name";
import { DomainError } from "@/shared/utils/error-handling";

// WHY: a code can hold a value of the row, so only a domain error code
// of the declared `<module>.<name>` shape is shown next to the name.
export function importErrorName(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return `${error.name} ${error.code}`;
  }
  if (
    error instanceof DomainError &&
    error.code !== undefined &&
    isModuleCodeShape(error.code)
  ) {
    return `${error.name} ${error.code}`;
  }
  return errorNameOf(error);
}
