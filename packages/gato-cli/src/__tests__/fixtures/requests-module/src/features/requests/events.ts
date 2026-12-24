import { z } from "zod";
import { defineEvents } from "@/shared/lib/events";

export const events = defineEvents({
  "requests.created": z.object({ requestId: z.string() }),
});
