import { z } from "zod";
import { defineEvents } from "@/shared/lib/events/define-events";

const link = z.object({
  shareLinkId: z.string(),
  target: z.string(),
  targetId: z.string(),
});

export const events = defineEvents({
  "share-links.created": link,
  "share-links.revoked": link,
  "share-links.opened": link,
});

export const emittedByCallers = ["share-links.created", "share-links.revoked"];
