import { defineWorkflow } from "@/features/workflows/define-workflow";
import { STATUS_BADGES } from "./contracts/quote-status";

interface Authors {
  createdById: string | null;
  submittedById: string | null;
}

function isAuthor(
  { createdById, submittedById }: Authors,
  userId: string | null,
): boolean {
  return (
    userId !== null && (userId === createdById || userId === submittedById)
  );
}

export const quoteWorkflow = defineWorkflow({
  key: "quotes.version",
  model: "QuoteVersion",
  field: "status",
  since: "statusSince",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: STATUS_BADGES.draft },
    pending_approval: {
      labelKey: "status-pending_approval",
      badge: STATUS_BADGES.pending_approval,
    },
    approved: { labelKey: "status-approved", badge: STATUS_BADGES.approved },
    sent: { labelKey: "status-sent", badge: STATUS_BADGES.sent },
    accepted: { labelKey: "status-accepted", badge: STATUS_BADGES.accepted },
    rejected: { labelKey: "status-rejected", badge: STATUS_BADGES.rejected },
    expired: { labelKey: "status-expired", badge: STATUS_BADGES.expired },
    superseded: {
      labelKey: "status-superseded",
      badge: STATUS_BADGES.superseded,
    },
  },
  transitions: {
    confirm: {
      from: ["draft"],
      to: "approved",
      permission: "quotes.edit",
      labelKey: "transition-confirm",
      refuse: ({ approvalReasons }) =>
        approvalReasons.length > 0 ? "quotes.approval-needed" : null,
    },
    submit: {
      from: ["draft"],
      to: "pending_approval",
      permission: "quotes.edit",
      labelKey: "transition-submit",
      refuse: ({ approvalReasons }) =>
        approvalReasons.length === 0 ? "quotes.approval-not-needed" : null,
      onTransition: async (tx, { recordId }, actor) => {
        const { organizationId, actorUserId } = actor;
        await tx.quoteVersion.updateMany({
          where: { id: recordId, organizationId },
          data: { submittedById: actorUserId, submittedAt: new Date() },
        });
      },
    },
    approve: {
      from: ["pending_approval"],
      to: "approved",
      permission: "quotes.approve",
      labelKey: "transition-approve",
      refuse: (version, { userId }) =>
        isAuthor(version, userId) ? "quotes.own-approval" : null,
      approvals: {
        covers: ["net", "gross", "validUntil", "submittedAt"],
        needs: () => ["quotes.approve"],
      },
    },
    return: {
      from: ["pending_approval"],
      to: "draft",
      permission: "quotes.approve",
      labelKey: "transition-return",
      reason: "required",
    },
    withdraw: {
      from: ["pending_approval"],
      to: "draft",
      permission: "quotes.edit",
      labelKey: "transition-withdraw",
      refuse: (version, { userId }) =>
        isAuthor(version, userId) ? null : "quotes.not-author",
    },
    reopen: {
      from: ["approved"],
      to: "draft",
      permission: "quotes.edit",
      labelKey: "transition-reopen",
    },
    send: {
      from: ["approved"],
      to: "sent",
      permission: "quotes.send",
      labelKey: "transition-send",
    },
    // WHY: the customer never sees two valid versions. Only the sending of a newer one does this.
    supersede: {
      from: ["sent", "rejected", "expired"],
      to: "superseded",
      permission: "quotes.send",
      labelKey: "transition-supersede",
    },
    expire: {
      from: ["sent"],
      to: "expired",
      permission: null,
      labelKey: "transition-expire",
      refuse: (_version, { userId }) =>
        userId === null ? null : "workflows.transition-not-allowed",
    },
    accept: {
      from: ["sent"],
      to: "accepted",
      permission: null,
      external: true,
      labelKey: "transition-accept",
    },
    reject: {
      from: ["sent"],
      to: "rejected",
      permission: null,
      external: true,
      labelKey: "transition-reject",
    },
    "record-acceptance": {
      from: ["sent"],
      to: "accepted",
      permission: "quotes.send",
      labelKey: "transition-record-acceptance",
    },
    "record-rejection": {
      from: ["sent"],
      to: "rejected",
      permission: "quotes.send",
      labelKey: "transition-record-rejection",
    },
  },
});
