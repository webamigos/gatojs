import { defineSubscribers } from "@/shared/lib/events";
import { enqueueJob, systemOrigin } from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";

export const subscribers = defineSubscribers({
  "organizations.deleted": {
    id: "jobs.purge-organization",
    run: async (event) => {
      try {
        await enqueueJob(
          systemOrigin("jobs: purge a deleted organization's queued jobs"),
          "jobs.purge-organization",
          { removedOrganizationId: event.organizationId },
        );
      } catch (error) {
        logger.error("[JOBS] Failed to enqueue the organization purge", {
          error: error instanceof Error ? error.message : String(error),
          removedOrganizationId: event.organizationId,
        });
      }
    },
  },
});
