import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import {
  readListParams,
  toRecord,
  valueOrUndefined,
  type ListParams,
} from "@/shared/lib/list/list-params";
import { INQUIRY_STATUSES } from "./inquiry-status";

const INQUIRY_SORT_COLUMNS = ["createdAt"] as const;

export const STATUS_FILTERS = [...INQUIRY_STATUSES, "all"] as const;

const statusFilterSchema = z.enum(STATUS_FILTERS);

export interface InquiryListFilters extends ListParams<
  (typeof INQUIRY_SORT_COLUMNS)[number]
> {
  status: z.infer<typeof statusFilterSchema> | undefined;
  ownerId: string | undefined;
  formId: string | undefined;
}

export function readInquiryListFilters(input: unknown): InquiryListFilters {
  throw new Error("not implemented");
}
