import { z } from "zod";
import {
  readPage as readListPage,
  valueOrUndefined,
} from "@/shared/lib/list/list-params";
import { isCalendarDay } from "@/shared/lib/timezone";
import { AUDIT_LOG_PAGE_SIZES, type AuditLogPageSize } from "./audit-log.types";

export {
  textSchema,
  toRecord,
  valueOrUndefined,
  withoutUndefined,
} from "@/shared/lib/list/list-params";

const DEFAULT_PAGE_SIZE = 25;

const calendarDaySchema = z.string().refine(isCalendarDay);

interface PageFilters {
  page: number;
  pageSize: AuditLogPageSize;
}

export function readPage(raw: Record<string, unknown>): PageFilters {
  return readListPage(raw, {
    pageSizes: AUDIT_LOG_PAGE_SIZES,
    defaultPageSize: DEFAULT_PAGE_SIZE,
  });
}

export function readDateRange(raw: Record<string, unknown>): {
  from: string | undefined;
  to: string | undefined;
} {
  return {
    from: valueOrUndefined(calendarDaySchema, raw.from),
    to: valueOrUndefined(calendarDaySchema, raw.to),
  };
}
