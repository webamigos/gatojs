import { z } from "zod";
import { defineWorkflow } from "@/features/workflows/define-workflow";
import { INQUIRY_RESULTS, STATUS_BADGES } from "./contracts/inquiry-status";

export const inquiryWorkflow = defineWorkflow({
  key: "inquiries.inquiry",
  model: "Inquiry",
  field: "status",
  since: "statusSince",
  initial: "new",
  statuses: {
    new: { labelKey: "status-new", badge: STATUS_BADGES.new },
    in_progress: {
      labelKey: "status-in_progress",
      badge: STATUS_BADGES.in_progress,
    },
    done: { labelKey: "status-done", badge: STATUS_BADGES.done },
    spam: { labelKey: "status-spam", badge: STATUS_BADGES.spam },
  },
  transitions: {
    start: {
      from: ["new"],
      to: "in_progress",
      permission: "inquiries.edit",
      labelKey: "transition-start",
      onTransition: async () => {
        throw new Error("not implemented");
      },
    },
    finish: {
      from: ["new", "in_progress"],
      to: "done",
      permission: "inquiries.edit",
      labelKey: "transition-finish",
      input: {
        schema: z.object({
          result: z.enum(INQUIRY_RESULTS, {
            error: "inquiries.result-missing",
          }),
        }),
        fields: {
          result: {
            labelKey: "field-result",
            options: {
              quote: "result-quote",
              answered: "result-answered",
              "not-for-us": "result-not-for-us",
            },
          },
        },
        keep: ["result"],
      },
      onTransition: async () => {
        throw new Error("not implemented");
      },
    },
    "mark-spam": {
      from: ["new", "in_progress"],
      to: "spam",
      permission: "inquiries.edit",
      labelKey: "transition-mark-spam",
      destructive: true,
    },
    "not-spam": {
      from: ["spam"],
      to: "new",
      permission: "inquiries.edit",
      labelKey: "transition-not-spam",
    },
    reopen: {
      from: ["done"],
      to: "in_progress",
      permission: "inquiries.edit",
      labelKey: "transition-reopen",
      onTransition: async () => {
        throw new Error("not implemented");
      },
    },
  },
});
