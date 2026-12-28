import { toRecord } from "./list-params";

export function readArchivedFilter(input: unknown): boolean {
  return toRecord(input).archived === "true";
}
