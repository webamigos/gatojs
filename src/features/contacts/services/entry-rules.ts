import { can } from "@/shared/lib/auth/permissions";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { refusal } from "./refusal";

const DAY_MS = 24 * 60 * 60 * 1000;

export function canChangeEntry(
  context: OrgContext,
  { authorId }: { authorId: string | null },
): boolean {
  return (
    can(context, "contacts.edit") &&
    (authorId === context.userId || can(context, "contacts.manage"))
  );
}

// WHY: one day ahead, because a meeting of today can be written down before it starts, also from
// another timezone.
export function momentOfEntry(typed: string | undefined, usual: Date): Date {
  if (typed === undefined) {
    return usual;
  }
  const moment = new Date(typed);
  if (moment.getTime() > Date.now() + DAY_MS) {
    throw refusal("core.invalid-input");
  }
  return moment;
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

function isSame(
  saved: EntryFields[keyof EntryFields],
  typed: EntryFields[keyof EntryFields],
): boolean {
  return saved instanceof Date && typed instanceof Date
    ? saved.getTime() === typed.getTime()
    : saved === typed;
}

export function changedEntryFields(
  saved: EntryFields,
  typed: EntryFields,
): (keyof EntryFields)[] {
  return FIELD_NAMES.filter((field) => !isSame(saved[field], typed[field]));
}
