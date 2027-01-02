import { z } from "zod";

export const INQUIRY_STATUSES = ["new", "in_progress", "done", "spam"] as const;

export const statusSchema = z.enum(INQUIRY_STATUSES);

export type InquiryStatus = z.infer<typeof statusSchema>;

export const OPEN_STATUSES = ["new", "in_progress"] as const;

export const STATUS_BADGES = {
  new: "info",
  in_progress: "warning",
  done: "success",
  spam: "outline",
} as const satisfies Record<InquiryStatus, string>;

export const INQUIRY_RESULTS = ["quote", "answered", "not-for-us"] as const;

export const resultSchema = z.enum(INQUIRY_RESULTS);

export type InquiryResult = z.infer<typeof resultSchema>;
