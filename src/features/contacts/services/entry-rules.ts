import { can } from "@/shared/lib/auth/permissions";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { refusal } from "./refusal";

const DAY_MS = 24 * 60 * 60 * 1000;

export function canChangeEntry(
  context: OrgContext,
  { authorId }: { authorId: string | null },
): boolean {
  return authorId === context.userId || can(context, "contacts.manage");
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
