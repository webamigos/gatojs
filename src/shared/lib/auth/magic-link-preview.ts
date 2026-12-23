import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";

const magicLinkRecordSchema = z.object({
  type: z.literal("magic-link"),
  email: z.string(),
});

export function magicLinkTokenDigest(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

export function magicLinkTokenIdentifier(token: string): string {
  return `magic-link:${magicLinkTokenDigest(token)}`;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    // WHY: JSON.parse of a string throws only a SyntaxError; an unreadable record is no record.
    return null;
  }
}

function emailOfRecord(value: string): string | null {
  const parsed = magicLinkRecordSchema.safeParse(parseJson(value));
  return parsed.success ? parsed.data.email : null;
}

export async function needsSecondFactor(email: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    select: { twoFactorEnabled: true },
  });
  return user?.twoFactorEnabled === true;
}

export async function magicLinkEmailForToken(
  token: string,
  now: Date,
): Promise<string | null> {
  const row = await prisma.verification.findFirst({
    where: {
      identifier: magicLinkTokenIdentifier(token),
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: "desc" },
    select: { value: true },
  });
  return row === null ? null : emailOfRecord(row.value);
}
