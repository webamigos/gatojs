import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

const value = z.enum(["default", "on", "off", "off-for-everybody"]);

export const events = defineEvents({
  "feature-flags.changed": z.object({
    key: z.string(),
    targetOrganizationId: z.string().nullable(),
    previous: value,
    next: z.enum([...value.options, "removed"]),
  }),
});
