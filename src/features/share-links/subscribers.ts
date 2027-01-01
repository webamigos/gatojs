import { trackAudit } from "@/shared/lib/audit";
import {
  defineSubscribers,
  type DomainEvent,
  type EventPayload,
} from "@/shared/lib/events/define-events";

type LinkEvent = "share-links.created" | "share-links.revoked";

async function auditLink({
  name,
  organizationId,
  actorUserId,
  serviceMode,
  impersonatedBy,
  payload: { shareLinkId, target, targetId },
}: DomainEvent<LinkEvent, EventPayload<LinkEvent>>): Promise<void> {
  await trackAudit({
    organizationId,
    actorUserId,
    serviceMode,
    impersonatedBy,
    action: name,
    entityType: "ShareLink",
    entityId: shareLinkId,
    newData: { target, targetId },
  });
}

export const subscribers = defineSubscribers({
  "share-links.created": { id: "share-links.audit-created", run: auditLink },
  "share-links.revoked": { id: "share-links.audit-revoked", run: auditLink },
});
