import { createHash, randomUUID } from "node:crypto";
import { APIError } from "better-auth/api";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";

export const TWO_FACTOR_ATTEMPT_SECONDS = 30;

const ATTEMPT_PREFIX = "two-factor-attempt:";

interface Attempt {
  id: string;
  token: string;
}

function tryAgain(): APIError {
  return new APIError("TOO_MANY_REQUESTS", {
    code: "TWO_FACTOR_TRY_AGAIN",
    message: "The previous attempt is still being checked",
  });
}

function attemptRowId(identifier: string): string {
  const hex = createHash("sha256").update(identifier).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

async function takeAttempt(userId: string): Promise<Attempt | null> {
  const identifier = `${ATTEMPT_PREFIX}${userId}`;
  const id = attemptRowId(identifier);
  const token = randomUUID();
  const now = new Date();
  await prisma.verification.deleteMany({
    where: { id, expiresAt: { lte: now } },
  });
  // WHY: the primary key lets one request in; skipDuplicates turns a taken key into a count of 0
  // instead of an error.
  const { count } = await prisma.verification.createMany({
    data: [
      {
        id,
        identifier,
        value: token,
        expiresAt: new Date(now.getTime() + TWO_FACTOR_ATTEMPT_SECONDS * 1000),
      },
    ],
    skipDuplicates: true,
  });
  return count === 1 ? { id, token } : null;
}

async function releaseAttempt(userId: string, attempt: Attempt): Promise<void> {
  try {
    await prisma.verification.deleteMany({
      where: { id: attempt.id, value: attempt.token },
    });
  } catch (error) {
    logger.error("[AUTH] Two-factor attempt could not be released", {
      userId,
      error,
    });
  }
}

export async function runAsOnlyAttempt<T>(
  userId: string,
  run: () => Promise<T>,
): Promise<T> {
  const attempt = await takeAttempt(userId);
  if (attempt === null) {
    throw tryAgain();
  }
  try {
    return await run();
  } finally {
    await releaseAttempt(userId, attempt);
  }
}
