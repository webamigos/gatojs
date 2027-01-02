import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import { isAllowedDueOn } from "../contracts/follow-up-day";
import {
  nextFollowUpSchema,
  plannedFollowUpSchema,
} from "../contracts/follow-up.schemas";
import { entryTextSchema } from "../contracts/entry.schemas";
import type { EntryKind } from "../contracts/entry.types";
import type { FollowUpView } from "../contracts/follow-up.types";

export interface FollowUpFormValues {
  dueOn: string;
  reasonId: string | null;
  note: string;
  assigneeId: string | null;
}

export function followUpValues(
  followUp: FollowUpView | undefined,
  userId: string,
): FollowUpFormValues {
  throw new Error("not implemented");
}

export type WrongFields = ReadonlySet<PropertyKey | undefined>;





// WHY: a day that has already passed may stay when only the rest of the follow-up changes.
export function readFollowUp(
  values: FollowUpFormValues,
  saved: FollowUpView | undefined,
  timezone: string,
): { input: FollowUpFormValues; wrong: WrongFields } {
  throw new Error("not implemented");
}

export interface DoneFormValues {
  kind: EntryKind;
  text: string;
  nextOn: string;
  nextNote: string;
}

export const NOTHING_TYPED: DoneFormValues = {
  kind: "call",
  text: "",
  nextOn: "",
  nextNote: "",
};

export function readDone(
  { kind, text, nextOn, nextNote }: DoneFormValues,
  timezone: string,
) {
  throw new Error("not implemented");
}
