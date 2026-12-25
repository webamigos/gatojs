import { z } from "zod";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_OFFSET = 10_000;

export const offsetWindowFields = {
  limit: z.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  offset: z.number().int().min(0).max(MAX_OFFSET).default(0),
};

export interface OffsetWindow {
  limit: number;
  offset: number;
}

export interface OffsetPage<T> {
  items: T[];
  hasMore: boolean;
}

export function rowsOfWindow({ limit, offset }: OffsetWindow): {
  take: number;
  skip: number;
} {
  return { take: limit + 1, skip: offset };
}

export function toOffsetPage<T>(
  rows: readonly T[],
  { limit }: OffsetWindow,
): OffsetPage<T> {
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}
