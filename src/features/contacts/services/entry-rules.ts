import { can } from "@/shared/lib/auth/permissions";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { refusal } from "./refusal";

const DAY_MS = 24 * 60 * 60 * 1000;

export function canChangeEntry(
  context: OrgContext,
  { authorId }: { authorId: string | null },
): boolean {
  throw new Error("not implemented");
}

// WHY: one day ahead, because a meeting of today can be written down before it starts, also from
// another timezone.
export function momentOfEntry(typed: string | undefined, usual: Date): Date {
  throw new Error("not implemented");
}

interface EntryFields {
  kind: string;
  text: string;
  occurredAt: Date;
  companyId: string | null;
  personId: string | null;
}

const FIELD_NAMES = [
  "kind",
  "text",
  "occurredAt",
  "companyId",
  "personId",
] as const satisfies readonly (keyof EntryFields)[];



export function changedEntryFields(
  saved: EntryFields,
  typed: EntryFields,
): (keyof EntryFields)[] {
  throw new Error("not implemented");
}
