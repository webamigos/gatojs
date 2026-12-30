import { readPage as readListPage } from "@/shared/lib/list/list-params";
import { AUDIT_LOG_PAGE_SIZES, type AuditLogPageSize } from "./audit-log.types";

export {
  textSchema,
  toRecord,
  valueOrUndefined,
  withoutUndefined,
} from "@/shared/lib/list/list-params";

const DEFAULT_PAGE_SIZE = 25;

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
