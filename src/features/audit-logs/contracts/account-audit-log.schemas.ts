import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import {
  AUDIT_LOG_TABS,
  type AccountAuditLogFilters,
} from "./account-audit-log.types";
import {
  readDateRange,
  readPage,
  textSchema,
  toRecord,
  valueOrUndefined,
  withoutUndefined,
} from "./filter-values";

const tabSchema = z.enum(AUDIT_LOG_TABS);

export const accountAuditLogFiltersSchema: z.ZodType<
  AccountAuditLogFilters,
  unknown
> = z.unknown().transform((input): AccountAuditLogFilters => {
  const raw = toRecord(input);
  return withoutUndefined({
    tab: valueOrUndefined(tabSchema, raw.tab) ?? "organization",
    ...readPage(raw),
    action: valueOrUndefined(textSchema, raw.action),
    subjectUserId: valueOrUndefined(idSchema, raw.subjectUserId),
    ...readDateRange(raw),
  });
});
