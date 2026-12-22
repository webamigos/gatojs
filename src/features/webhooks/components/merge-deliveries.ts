import type { WebhookDeliveryPage } from "../contracts/webhook.types";

// WHY: a refresh reads only the newest page; without a shared row there could be a gap between
// it and the rows loaded before, so the older ones are dropped and can be loaded again.
export function mergeDeliveries(
  newest: WebhookDeliveryPage,
  loaded: WebhookDeliveryPage | null,
): WebhookDeliveryPage {
  if (loaded === null || newest.nextCursor === null) {
    return newest;
  }
  const newestIds = new Set(newest.items.map(({ id }) => id));
  const older = loaded.items.filter(({ id }) => !newestIds.has(id));
  if (older.length === loaded.items.length) {
    return newest;
  }
  return {
    items: [...newest.items, ...older],
    nextCursor: loaded.nextCursor,
  };
}
