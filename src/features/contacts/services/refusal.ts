import { Prisma } from "@/generated/prisma/client";
import { DomainError } from "@/shared/utils/error-handling";

export function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}

const CONSTRAINTS = { unique: "P2002", reference: "P2003" } as const;

export async function refuseBrokenConstraint<T>(
  constraint: keyof typeof CONSTRAINTS,
  code: string,
  save: () => Promise<T>,
): Promise<T> {
  try {
    return await save();
  } catch (error) {
    const isBroken =
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === CONSTRAINTS[constraint];
    throw isBroken ? refusal(code) : error;
  }
}
