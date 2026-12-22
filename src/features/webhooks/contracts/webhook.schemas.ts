import { z } from "zod";
import { extensionPoints } from "@/extension-points.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import { checkOutboundUrl, type OutboundPolicy } from "@/shared/lib/outbound";
import { WEBHOOKS_ERROR_CODES, type WebhooksErrorCode } from "./error-codes";

const INVALID_URL: WebhooksErrorCode = "webhooks.invalid-url";
const HOST_NOT_ALLOWED: WebhooksErrorCode = "webhooks.host-not-allowed";
const UNKNOWN_EVENT: WebhooksErrorCode = "webhooks.unknown-event";
const NO_EVENTS: WebhooksErrorCode = "webhooks.no-events";
const FAILED: WebhooksErrorCode = "webhooks.failed";

const subscribableEvents = new Set(webhookEventNames(extensionPoints));

export function endpointUrlSchema(policy: OutboundPolicy) {
  return z.string({ error: INVALID_URL }).superRefine((url, issues) => {
    const check = checkOutboundUrl(url, policy);
    if (!check.ok) {
      issues.addIssue({
        code: "custom",
        message:
          check.problem === "not-allowed" ? HOST_NOT_ALLOWED : INVALID_URL,
      });
    }
  });
}

const descriptionSchema = z.string().trim().min(1).max(200);

const eventsSchema = z
  .array(
    z
      .string()
      .refine((name) => subscribableEvents.has(name), { error: UNKNOWN_EVENT }),
  )
  .min(1, { error: NO_EVENTS })
  .max(50)
  .refine((names) => new Set(names).size === names.length);

export function createEndpointSchema(policy: OutboundPolicy) {
  return z.object({
    url: endpointUrlSchema(policy),
    description: descriptionSchema,
    events: eventsSchema,
  });
}

export function updateEndpointSchema(policy: OutboundPolicy) {
  return z.object({
    id: z.uuid(),
    url: endpointUrlSchema(policy).optional(),
    description: descriptionSchema.optional(),
    events: eventsSchema.optional(),
  });
}

export const endpointIdSchema = z.object({ id: z.uuid() });

export const setEndpointEnabledSchema = endpointIdSchema.extend({
  enabled: z.boolean(),
});

export const deliveryIdSchema = z.object({ deliveryId: z.uuid() });

export function invalidEndpointCode(error: z.ZodError): WebhooksErrorCode {
  const messages = error.issues.map(({ message }) => message);
  return WEBHOOKS_ERROR_CODES.find((code) => messages.includes(code)) ?? FAILED;
}
