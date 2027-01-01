import { env } from "@/env";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";
import { ShareLinkError } from "../define-share-target";
import { findShareTarget } from "../registry";
import {
  workingLinks,
  type SharedRecord,
  type ShareLinkContext,
  type ShareLinkTransaction,
} from "./share-link-record";
import { createToken } from "./token";

const MAX_WORKING_LINKS = 10;
const MAX_YEARS = 10;
const TOO_MANY = "share-links.too-many";

function assertEnd(expiresAt: Date, now: Date): void {
  const latest = new Date(now);
  latest.setUTCFullYear(latest.getUTCFullYear() + MAX_YEARS);
  if (!(expiresAt > now && expiresAt <= latest)) {
    throw new ShareLinkError(
      `A share link must end in the future, at most ${MAX_YEARS} years from now`,
    );
  }
}

export async function createShareLink(
  tx: ShareLinkTransaction,
  context: ShareLinkContext,
  { target, targetId, expiresAt }: SharedRecord & { expiresAt: Date },
): Promise<{ id: string; url: string }> {
  const { path } = await findShareTarget(target);
  assertEnd(expiresAt, new Date());
  const { organizationId, userId } = context;
  await lockForOrganization(tx, organizationId, `share-links:${targetId}`);
  const working = await tx.shareLink.count({
    where: workingLinks(context, { target, targetId }, new Date()),
  });
  if (working >= MAX_WORKING_LINKS) {
    throw new DomainError(TOO_MANY, { code: TOO_MANY });
  }
  const { token, tokenHash } = createToken(organizationId);
  const { id } = await tx.shareLink.create({
    data: {
      organizationId,
      target,
      targetId,
      tokenHash,
      expiresAt,
      createdById: userId,
    },
    select: { id: true },
  });
  return { id, url: `${env.APP_URL.replace(/\/$/, "")}${path(token)}` };
}
