import { z } from "zod";

export const APPROVAL_REASONS = [
  "discount",
  "margin",
  "margin-unknown",
  "no-list-price",
] as const;

export const approvalReasonSchema = z.enum(APPROVAL_REASONS);

export type ApprovalReason = z.infer<typeof approvalReasonSchema>;
