import { z } from "zod";
import { isCalendarDay } from "@/shared/lib/timezone";
import { AUDIT_LOG_PAGE_SIZES, type AuditLogPageSize } from "./audit-log.types";

const DEFAULT_PAGE_SIZE = 25;

const MAX_PAGE = 1_000_000;

const pageSchema = z.coerce.number().int().min(1).max(MAX_PAGE);
const pageSizeSchema = z.coerce
  .number()
  .pipe(z.union(AUDIT_LOG_PAGE_SIZES.map((size) => z.literal(size))));
export const textSchema = z.string().trim().min(1).max(200);

const calendarDaySchema = z.string().refine(isCalendarDay);

export function valueOrUndefined<T>(schema: z.ZodType<T>, value: unknown) {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function toRecord(input: unknown): Record<string, unknown> {
  return typeof input === "object" && input !== null
    ? (input as Record<string, unknown>)
    : {};
}

export function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as T;
}

interface PageFilters {
  page: number;
  pageSize: AuditLogPageSize;
}

export function readPage(raw: Record<string, unknown>): PageFilters {
  return {
    page: valueOrUndefined(pageSchema, raw.page) ?? 1,
    pageSize:
      valueOrUndefined(pageSizeSchema, raw.pageSize) ?? DEFAULT_PAGE_SIZE,
  };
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
