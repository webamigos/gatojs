import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "partners.joined": z.object({ userId: z.string(), company: z.string() }),
});
