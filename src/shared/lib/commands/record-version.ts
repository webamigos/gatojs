import { z } from "zod";
import type { OperationResult } from "@/shared/types/common";
import { failure } from "./command-failure";

export const recordVersionSchema = z.iso.datetime({ precision: 3 });

export function recordVersion(updatedAt: Date): string {
  return updatedAt.toISOString();
}

// WHY: Postgres keeps microseconds and JavaScript only milliseconds, so an equal moment would
// miss a row written by SQL.
export function withinMillisecond(moment: Date): { gte: Date; lt: Date } {
  return { gte: moment, lt: new Date(moment.getTime() + 1) };
}

export function unchangedSince(version: string): {
  updatedAt: { gte: Date; lt: Date };
} {
  return { updatedAt: withinMillisecond(new Date(version)) };
}

export async function recordChangedOrNotFound(
  count: () => Promise<number>,
): Promise<OperationResult<never>> {
  const left = await count();
  return failure(left === 0 ? "core.record-not-found" : "core.record-changed");
}
