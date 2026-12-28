import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "workflows.waiting-mail-changed": z.object({ enabled: z.boolean() }),
});
