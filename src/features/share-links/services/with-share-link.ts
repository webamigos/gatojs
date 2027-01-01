import { headers } from "next/headers";
import { runWithoutSession } from "@/shared/lib/auth/without-session";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { featureOf } from "../define-share-target";
import { findShareTarget } from "../registry";
import { blockedAddressSeconds, countFailedCall } from "./failed-openings";
import { isWorking } from "./share-link-record";
import { readToken, type TokenClaim } from "./token";

export interface OpenShareLink {
  id: string;
  organizationId: string;
  targetId: string;
}

export type ShareLinkAnswer<T> =
  | { status: "open"; value: T }
  | { status: "closed" }
  | { status: "limited"; retryAfterSeconds: number };

const CLOSED = { status: "closed" } as const;

async function visitorAddress(): Promise<string | null> {
  // WHY: the auth configuration reads env when it loads, and `next build` loads this file
  // without env.
  const { clientAddress } = await import("@/shared/lib/auth/client-address");
  return clientAddress(await headers());
}

function findLink({ organizationId, tokenHash }: TokenClaim) {
  return prisma.shareLink.findFirst({
    where: { organizationId, tokenHash },
    select: {
      id: true,
      organizationId: true,
      target: true,
      targetId: true,
      expiresAt: true,
      revokedAt: true,
    },
  });
}

export async function withShareLink<T>(
  { token, target }: { token: string; target: string },
  fn: (link: OpenShareLink) => Promise<T>,
): Promise<ShareLinkAnswer<T>> {
  if (!isModuleEnabled("share-links") || !isModuleEnabled(featureOf(target))) {
    return CLOSED;
  }
  await findShareTarget(target);
  const claim = readToken(token);
  if (claim === null) {
    return CLOSED;
  }
  const address = await visitorAddress();
  const retryAfterSeconds = await blockedAddressSeconds(address);
  if (retryAfterSeconds !== null) {
    return { status: "limited", retryAfterSeconds };
  }
  const link = await findLink(claim);
  if (link === null || link.target !== target) {
    await countFailedCall(address, "invalid");
    return CLOSED;
  }
  if (!isWorking(link, new Date())) {
    return CLOSED;
  }
  const { id, organizationId, targetId } = link;
  const value = await runInRequestOrganization({ organizationId }, () =>
    runWithoutSession(() => fn({ id, organizationId, targetId })),
  );
  return { status: "open", value };
}
