import { Prisma } from "@/generated/prisma/client";
import { errorNameOf } from "@/shared/lib/error-name";

// WHY: the code of any other error can hold a value of the row.
export function importErrorName(error: unknown): string {
  return error instanceof Prisma.PrismaClientKnownRequestError
    ? `${error.name} ${error.code}`
    : errorNameOf(error);
}
