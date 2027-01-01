import {
  workingLinks,
  type SharedRecord,
  type ShareLinkContext,
  type ShareLinkTransaction,
} from "./share-link-record";

export async function revokeShareLinks(
  tx: ShareLinkTransaction,
  context: ShareLinkContext,
  record: SharedRecord,
): Promise<{ ids: string[] }> {
  const now = new Date();
  const revoked = await tx.shareLink.updateManyAndReturn({
    where: workingLinks(context, record, now),
    data: { revokedAt: now, revokedById: context.userId },
    select: { id: true },
  });
  return { ids: revoked.map(({ id }) => id) };
}
