import { trackAudit } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events";
import { logger } from "@/shared/lib/logger";

export const subscribers = defineSubscribers({
  "partners.joined": {
    id: "partners.audit-joined",
    run: async (event) => {
      await trackAudit({
        organizationId: event.organizationId,
        actorUserId: event.actorUserId,
        action: "partner.joined",
        entityType: "User",
        entityId: event.payload.userId,
        newData: { company: event.payload.company },
      });
    },
  },
  "organizations.member-removed": {
    id: "partners.log-removed-member",
    run: (event) => {
      logger.info("A partner left", {
        organizationId: event.organizationId,
        userId: event.payload.userId,
      });
    },
  },
});
