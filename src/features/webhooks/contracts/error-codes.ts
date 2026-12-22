export const WEBHOOKS_ERROR_CODES = [
  "webhooks.invalid-url",
  "webhooks.host-not-allowed",
  "webhooks.unknown-event",
  "webhooks.no-events",
  "webhooks.limit-reached",
  "webhooks.endpoint-not-found",
  "webhooks.rotation-pending",
  "webhooks.delivery-not-found",
  "webhooks.endpoint-disabled",
  "webhooks.too-many-manual-deliveries",
  "webhooks.failed",
] as const;

export type WebhooksErrorCode = (typeof WEBHOOKS_ERROR_CODES)[number];
