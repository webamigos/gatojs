import type {
  SharedRecord,
  ShareLinkContext,
  ShareLinkTransaction,
} from "./share-link-record";

export async function deleteShareLinks(
  tx: ShareLinkTransaction,
  { organizationId }: Pick<ShareLinkContext, "organizationId">,
  { target, targetId }: SharedRecord,
): Promise<void> {
  await tx.shareLink.deleteMany({
    where: { organizationId, target, targetId },
  });
}
