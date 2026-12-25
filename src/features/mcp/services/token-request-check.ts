import { createHash } from "node:crypto";
import { APIError } from "better-auth/api";
import { prisma } from "@/shared/lib/prisma";
import { authorizationCodeSchema } from "../contracts/authorization-code.schemas";
import type { Grant } from "../contracts/grant.types";
import { consentGivenBefore } from "./current-consent";
import { deleteExpiredRefreshTokens } from "./expired-refresh-tokens";

interface IssuedCredential extends Omit<Grant, "organizationId"> {
  organizationId: string | null;
  createdAt: Date | null;
}

interface IssuedRefreshToken extends IssuedCredential {
  expiresAt: Date;
}

function storedForm(credential: string): string {
  return createHash("sha256").update(credential).digest("base64url");
}

async function storedRefreshToken(
  token: string,
): Promise<IssuedRefreshToken | null> {
  const stored = await prisma.oauthRefreshToken.findUnique({
    where: { token: storedForm(token) },
    select: {
      userId: true,
      clientId: true,
      referenceId: true,
      createdAt: true,
      expiresAt: true,
    },
  });
  return stored && { ...stored, organizationId: stored.referenceId };
}

async function storedCode(code: string): Promise<IssuedCredential | null> {
  const stored = await prisma.verification.findFirst({
    where: { identifier: storedForm(code) },
    select: { value: true, createdAt: true },
  });
  const parsed = authorizationCodeSchema.safeParse(stored?.value);
  return stored && parsed.success
    ? { ...parsed.data, createdAt: stored.createdAt }
    : null;
}

async function belongsToCurrentConsent({
  userId,
  clientId,
  organizationId,
  createdAt,
}: IssuedCredential): Promise<boolean> {
  if (organizationId === null || createdAt === null) {
    return false;
  }
  const consent = await prisma.oauthConsent.findFirst({
    where: consentGivenBefore(
      { userId, clientId, organizationId },
      Math.floor(createdAt.getTime() / 1000),
    ),
    select: { id: true },
  });
  return consent !== null;
}

function invalidGrant(description: string): APIError {
  return new APIError("BAD_REQUEST", {
    error: "invalid_grant",
    error_description: description,
  });
}

async function isUsableRefreshToken(token: string): Promise<boolean> {
  const issued = await storedRefreshToken(token);
  if (issued === null) {
    return false;
  }
  const now = new Date();
  await deleteExpiredRefreshTokens(issued, now);
  return issued.expiresAt >= now && (await belongsToCurrentConsent(issued));
}

async function refuseEndedRefreshToken(token: string): Promise<void> {
  if (!(await isUsableRefreshToken(token))) {
    throw invalidGrant("invalid refresh token");
  }
}

async function refuseEndedCode(code: string): Promise<void> {
  const issued = await storedCode(code);
  if (issued !== null && !(await belongsToCurrentConsent(issued))) {
    throw invalidGrant("invalid code");
  }
}

// WHY: a request in flight can store a token or a code after a disconnect deleted the others. It
// must not come back to life when the same app is connected again.
export async function refuseEndedCredential(body: unknown): Promise<void> {
  const { grant_type, refresh_token, code } = (body ?? {}) as Record<
    string,
    unknown
  >;
  if (grant_type === "refresh_token" && typeof refresh_token === "string") {
    await refuseEndedRefreshToken(refresh_token);
  }
  if (grant_type === "authorization_code" && typeof code === "string") {
    await refuseEndedCode(code);
  }
}
