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

function emailOfRecord(value: string): string | null {
  try {
    const parsed = magicLinkRecordSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data.email : null;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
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
