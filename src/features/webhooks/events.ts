import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "webhooks.endpoint-created": z.object({
    endpointId: z.string(),
    host: z.string(),
    events: z.array(z.string()),
  }),
  "webhooks.endpoint-updated": z.object({
    endpointId: z.string(),
    changed: z.array(z.enum(["url", "description", "events"])),
  }),
  "webhooks.endpoint-enabled": z.object({ endpointId: z.string() }),
  "webhooks.endpoint-disabled": z.object({
    endpointId: z.string(),
    reason: z.enum(["manual", "failures", "gone"]),
  }),
  "webhooks.secret-rotated": z.object({ endpointId: z.string() }),
  "webhooks.endpoint-deleted": z.object({ endpointId: z.string() }),
  "webhooks.delivery-resent": z.object({
    endpointId: z.string(),
    deliveryId: z.string(),
    eventId: z.string(),
  }),
  "webhooks.test-sent": z.object({
    endpointId: z.string(),
    deliveryId: z.string(),
  }),
});
