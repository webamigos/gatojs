import { Prisma } from "@/generated/prisma/client";
import { refusal } from "./catalog-client";

function isTaken(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export async function refuseTaken<T>(
  code: string,
  save: () => Promise<T>,
): Promise<T> {
  try {
    return await save();
  } catch (error) {
    throw isTaken(error) ? refusal(code) : error;
  }
}
