import type { PaginatedResult } from "@/shared/types/common";

export interface PageWindow {
  skip: number;
  take: number;
}

export interface ListGroup<T> {
  count(): Promise<number>;
  find(window: PageWindow): Promise<T[]>;
}

export interface LoadPageInput<T> {
  page: number;
  pageSize: number;
  groups:
    | readonly [ListGroup<T>]
    | readonly [first: ListGroup<T>, second: ListGroup<T>];
}

interface PageSummary {
  totalItems: number;
  totalPages: number;
  currentPage: number;
  pageSize: number;
}

function summarizePage(
  page: number,
  pageSize: number,
  totalItems: number,
): PageSummary {
  const totalPages = Math.ceil(totalItems / pageSize);
  return {
    totalItems,
    totalPages,
    currentPage: Math.max(1, Math.min(page, totalPages)),
    pageSize,
  };
}

function readRows<T>(
  group: ListGroup<T>,
  from: number,
  to: number,
): Promise<T[]> {
  return to > from
    ? group.find({ skip: from, take: to - from })
    : Promise.resolve([]);
}

async function loadFromOneGroup<T>(
  page: number,
  pageSize: number,
  group: ListGroup<T>,
): Promise<PaginatedResult<T>> {
  const findPage = (number: number) =>
    group.find({ skip: (number - 1) * pageSize, take: pageSize });

  const [rows, totalItems] = await Promise.all([findPage(page), group.count()]);
  const summary = summarizePage(page, pageSize, totalItems);
  const isAfterTheEnd = totalItems > 0 && page > summary.totalPages;

  return {
    items: isAfterTheEnd ? await findPage(summary.currentPage) : rows,
    ...summary,
  };
}

async function loadFromTwoGroups<T>(
  page: number,
  pageSize: number,
  first: ListGroup<T>,
  second: ListGroup<T>,
): Promise<PaginatedResult<T>> {
  const [firstCount, secondCount] = await Promise.all([
    first.count(),
    second.count(),
  ]);
  const summary = summarizePage(page, pageSize, firstCount + secondCount);
  const start = (summary.currentPage - 1) * pageSize;
  const end = Math.min(start + pageSize, summary.totalItems);

  const [firstRows, secondRows] = await Promise.all([
    readRows(first, start, Math.min(end, firstCount)),
    readRows(second, Math.max(start - firstCount, 0), end - firstCount),
  ]);

  return { items: [...firstRows, ...secondRows], ...summary };
}

export function loadPage<T>({
  page,
  pageSize,
  groups,
}: LoadPageInput<T>): Promise<PaginatedResult<T>> {
  const [first, second] = groups;
  return second === undefined
    ? loadFromOneGroup(page, pageSize, first)
    : loadFromTwoGroups(page, pageSize, first, second);
}
