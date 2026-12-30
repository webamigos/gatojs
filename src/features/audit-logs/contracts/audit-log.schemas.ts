import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { readDayRange } from "@/shared/lib/list/day-range";
import {
  AUDIT_LOG_SORT_COLUMNS,
  type AuditLogFilters,
} from "./audit-log.types";
import {
  readPage,
  textSchema,
  toRecord,
  valueOrUndefined,
  withoutUndefined,
} from "./filter-values";

const sortBySchema = z.enum(AUDIT_LOG_SORT_COLUMNS);
const sortDirSchema = z.enum(["asc", "desc"]);

export const auditLogFiltersSchema: z.ZodType<AuditLogFilters, unknown> = z
  .unknown()
  .transform((input): AuditLogFilters => {
    const raw = toRecord(input);
    return withoutUndefined({
      ...readPage(raw),
      sortBy: valueOrUndefined(sortBySchema, raw.sortBy) ?? "createdAt",
      sortDir: valueOrUndefined(sortDirSchema, raw.sortDir) ?? "desc",
      userId: valueOrUndefined(idSchema, raw.userId),
      action: valueOrUndefined(textSchema, raw.action),
      entityType: valueOrUndefined(textSchema, raw.entityType),
      entityId: valueOrUndefined(textSchema, raw.entityId),
      ...readDayRange(raw),
    } as AuditLogFilters);
  });
