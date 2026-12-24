import { z } from "zod";
import {
  TABLE_DEFAULT_PAGE_SIZE,
  TABLE_PAGE_SIZE_OPTIONS,
} from "@/shared/constants/table-pagination";
import { MAX_SEARCH_LENGTH } from "@/shared/lib/list/search-limit";

const MAX_PAGE = 1_000_000;

const SORT_DIRECTIONS = ["asc", "desc"] as const;

export type SortDirection = (typeof SORT_DIRECTIONS)[number];

export interface ListSort<Column extends string> {
  sortBy: Column;
  sortDir: SortDirection;
}

export interface ListParamsOptions<Column extends string> {
  sortColumns: readonly Column[];
  defaultSort: ListSort<NoInfer<Column>>;
}

export interface ListParams<Column extends string> extends ListSort<Column> {
  page: number;
  pageSize: (typeof TABLE_PAGE_SIZE_OPTIONS)[number];
  search: string | undefined;
}

export interface PageOptions<Size extends number> {
  pageSizes: readonly Size[];
  defaultPageSize: NoInfer<Size>;
}

// WHY: coercion alone reads the repeated parameter ["2"] as 2.
const numberSchema = z
  .union([z.string(), z.number()])
  .transform(Number)
  .pipe(z.number().int());
const pageSchema = numberSchema.pipe(z.number().min(1).max(MAX_PAGE));
const sortDirectionSchema = z.enum(SORT_DIRECTIONS);

// WHY: Postgres refuses a text with a null character, so the query would fail.
export const textSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_SEARCH_LENGTH)
  .refine((text) => !text.includes("\u0000"));

export function valueOrUndefined<T>(
  schema: z.ZodType<T>,
  value: unknown,
): T | undefined {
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

export function readPage<const Size extends number>(
  raw: Record<string, unknown>,
  { pageSizes, defaultPageSize }: PageOptions<Size>,
): { page: number; pageSize: Size } {
  const requestedSize = valueOrUndefined(numberSchema, raw.pageSize);
  return {
    page: valueOrUndefined(pageSchema, raw.page) ?? 1,
    pageSize:
      pageSizes.find((size) => size === requestedSize) ?? defaultPageSize,
  };
}

function readSort<Column extends string>(
  raw: Record<string, unknown>,
  { sortColumns, defaultSort }: ListParamsOptions<Column>,
): ListSort<Column> {
  const sortBy =
    sortColumns.find((column) => column === raw.sortBy) ?? defaultSort.sortBy;
  const defaultDirection =
    sortBy === defaultSort.sortBy ? defaultSort.sortDir : "asc";
  return {
    sortBy,
    sortDir:
      valueOrUndefined(sortDirectionSchema, raw.sortDir) ?? defaultDirection,
  };
}

export function readListParams<const Column extends string>(
  input: unknown,
  options: ListParamsOptions<Column>,
): ListParams<Column> {
  const raw = toRecord(input);
  return {
    ...readPage(raw, {
      pageSizes: TABLE_PAGE_SIZE_OPTIONS,
      defaultPageSize: TABLE_DEFAULT_PAGE_SIZE,
    }),
    ...readSort(raw, options),
    search: valueOrUndefined(textSchema, raw.search),
  };
}
