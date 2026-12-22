import { z } from "zod";
import { extensionPoints } from "@/extension-points.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import { idSchema } from "@/shared/lib/ids";
import { checkOutboundUrl, type OutboundPolicy } from "@/shared/lib/outbound";
import { WEBHOOKS_ERROR_CODES, type WebhooksErrorCode } from "./error-codes";
import { DESCRIPTION_MAX_LENGTH } from "./limits";

const INVALID_URL: WebhooksErrorCode = "webhooks.invalid-url";
const HOST_NOT_ALLOWED: WebhooksErrorCode = "webhooks.host-not-allowed";
const UNKNOWN_EVENT: WebhooksErrorCode = "webhooks.unknown-event";
const NO_EVENTS: WebhooksErrorCode = "webhooks.no-events";
const FAILED: WebhooksErrorCode = "webhooks.failed";

const subscribableEvents = new Set(webhookEventNames(extensionPoints));

const HIDDEN_CHARACTERS = /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;

export function endpointUrlSchema(policy: OutboundPolicy) {
  return z.string({ error: INVALID_URL }).transform((typed, issues) => {
    const refuse = (message: WebhooksErrorCode) => {
      issues.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    const check = checkOutboundUrl(typed, policy);
    if (!check.ok) {
      return refuse(
        check.problem === "not-allowed" ? HOST_NOT_ALLOWED : INVALID_URL,
      );
    }
    const address = check.url.href;
    // WHY: parsing can lengthen an address past the limit, and runCommand parses the result again.
    return checkOutboundUrl(address, policy).ok ? address : refuse(INVALID_URL);
  });
}

const descriptionSchema = z
  .string()
  .trim()
  .min(1)
  .max(DESCRIPTION_MAX_LENGTH)
  .refine((text) => !HIDDEN_CHARACTERS.test(text));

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
    id: idSchema,
    url: endpointUrlSchema(policy).optional(),
    description: descriptionSchema.optional(),
    events: eventsSchema.optional(),
  });
}

export const endpointIdSchema = z.object({ id: idSchema });

export const setEndpointEnabledSchema = endpointIdSchema.extend({
  enabled: z.boolean(),
});

export const deliveryIdSchema = z.object({ deliveryId: idSchema });

export const deliveryListSchema = z.object({
  endpointId: idSchema,
  cursor: idSchema.optional(),
});

export function invalidEndpointCode(error: z.ZodError): WebhooksErrorCode {
  const messages = error.issues.map(({ message }) => message);
  return WEBHOOKS_ERROR_CODES.find((code) => messages.includes(code)) ?? FAILED;
}
