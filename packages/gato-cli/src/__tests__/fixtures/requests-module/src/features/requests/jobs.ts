import { z } from "zod";
import { runSystemTransition } from "@/features/workflows/api";
import { emitEvent } from "@/shared/lib/events";
import { idSchema } from "@/shared/lib/ids";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";
import { DomainError } from "@/shared/utils/error-handling";
import { requestWorkflow } from "./request-workflow";

export const jobs = defineJobs({
  "requests.auto-submit": {
    scope: "organization",
    payload: z.object({ requestId: idSchema }),
    run: async ({ requestId }, ctx) => {
      try {
        await runSystemTransition(
          requestWorkflow,
          ctx,
          { recordId: requestId, transition: "submit", from: "draft" },
          (tx, change) =>
            emitEvent(ctx, "requests.request-transitioned", change, { tx }),
        );
      } catch (error) {
        // WHY: a job can run twice, and the request can be changed or deleted before it runs.
        if (!(error instanceof DomainError)) {
          throw error;
        }
        ctx.log.info("request not submitted", { requestId, code: error.code });
      }
    },
  },
});

export const schedules = defineSchedules({});
