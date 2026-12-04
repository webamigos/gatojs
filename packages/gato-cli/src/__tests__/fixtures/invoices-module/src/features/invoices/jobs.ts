import { z } from "zod";
import { defineJobs, defineSchedules } from "@/shared/lib/jobs";

export const jobs = defineJobs({
  "invoices.daily-summary": {
    scope: "organization",
    payload: z.object({}),
    run: (_payload, ctx) => {
      ctx.log.info("invoices daily summary", {
        organizationId: ctx.organizationId,
      });
    },
  },
  "invoices.recalculate": {
    scope: "organization",
    payload: z.object({ invoiceId: z.string() }),
    run: ({ invoiceId }, ctx) => {
      ctx.log.info("invoice recalculated", {
        organizationId: ctx.organizationId,
        invoiceId,
      });
    },
  },
});

export const schedules = defineSchedules({
  "invoices.daily-summary-8am": {
    job: "invoices.daily-summary",
    cron: "0 8 * * *",
    timezone: "organization",
    enabledByDefault: true,
  },
});
