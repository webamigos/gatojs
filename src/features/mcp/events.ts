import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "mcp.connected": z.object({
    userId: z.string(),
    clientId: z.string(),
    clientName: z.string().nullable(),
    scopes: z.array(z.string()),
  }),
  "mcp.disconnected": z.object({
    userId: z.string(),
    clientId: z.string(),
    clientName: z.string().nullable().optional(),
    reason: z.enum(["user", "member-removed", "credentials-changed"]),
  }),
});
