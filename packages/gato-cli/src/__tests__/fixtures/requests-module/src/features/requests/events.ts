import { z } from "zod";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events";

export const events = defineEvents({
  "requests.created": z.object({ requestId: z.string() }),
  "requests.updated": z.object({ requestId: z.string() }),
  "requests.deleted": z.object({ requestId: z.string() }),
  "requests.request-transitioned": statusTransitionEvent,
});
