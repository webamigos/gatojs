import { createHmac } from "node:crypto";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";

export const OLD_TRUST_RECORD = "trust-device-from-an-earlier-plugin";

export async function storeTrustedDevice(
  userId: string,
): Promise<{ name: string; value: string }> {
  const { secret, createAuthCookie } = await auth.$context;
  await prisma.verification.create({
    data: {
      identifier: OLD_TRUST_RECORD,
      value: userId,
      expiresAt: new Date("2099-01-01T00:00:00.000Z"),
    },
  });
  const token = createHmac("sha256", secret)
    .update(`${userId}!${OLD_TRUST_RECORD}`)
    .digest("base64url");
  const value = `${token}!${OLD_TRUST_RECORD}`;
  const signature = createHmac("sha256", secret).update(value).digest("base64");
  return {
    name: createAuthCookie("trust_device").name,
    value: encodeURIComponent(`${value}.${signature}`),
  };
}

export async function trustRecords(): Promise<string[]> {
  const rows = await prisma.verification.findMany({
    where: { identifier: { startsWith: "trust-device-" } },
    select: { identifier: true },
  });
  return rows.map(({ identifier }) => identifier);
}
