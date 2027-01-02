import type { OpenShareLink } from "./with-share-link";
import { workingLinks, type ShareLinkTransaction } from "./share-link-record";

// WHY: the link was checked before this transaction. Writing the same value locks its row, so a
// link that is closed now either waits for the work behind it or stops it.
export async function holdShareLink(
  tx: ShareLinkTransaction,
  target: string,
  { id, organizationId, targetId }: OpenShareLink,
): Promise<boolean> {
  const { count } = await tx.shareLink.updateMany({
    where: {
      ...workingLinks({ organizationId }, { target, targetId }, new Date()),
      id,
    },
    data: { revokedAt: null },
  });
  return count === 1;
}
