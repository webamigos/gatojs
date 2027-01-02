import { z } from "zod";
import { defineWorkflow } from "@/features/workflows/define-workflow";
import { INQUIRY_RESULTS, STATUS_BADGES } from "./contracts/inquiry-status";
import { areMembers } from "./services/members";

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
      onTransition: async (tx, { recordId }, actor) => {
        const { organizationId, actorUserId } = actor;
        // WHY: in service mode the actor does not belong to the organization, so the inquiry would
        // wait for somebody from outside.
        if (
          actorUserId !== null &&
          (await areMembers(tx, organizationId, [actorUserId]))
        ) {
          await tx.inquiry.updateMany({
            where: { id: recordId, organizationId, ownerId: null },
            data: { ownerId: actorUserId },
          });
        }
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
      onTransition: async (tx, { recordId }, { organizationId }, input) => {
        await tx.inquiry.updateMany({
          where: { id: recordId, organizationId },
          data: { result: input.result },
        });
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
      onTransition: async (tx, { recordId }, { organizationId }) => {
        await tx.inquiry.updateMany({
          where: { id: recordId, organizationId },
          data: { result: null },
        });
      },
    },
  },
});
