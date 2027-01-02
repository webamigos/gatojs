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
  assigneeId: string | null,
): FollowUpFormValues {
  return followUp === undefined
    ? { dueOn: "", reasonId: null, note: "", assigneeId }
    : {
        dueOn: followUp.dueOn,
        reasonId: followUp.reason?.id ?? null,
        note: followUp.note ?? "",
        assigneeId: followUp.assignee?.id ?? null,
      };
}

export type WrongFields = ReadonlySet<PropertyKey | undefined>;

function wrongFields(error: { issues: { path: PropertyKey[] }[] } | undefined) {
  return new Set((error?.issues ?? []).map(({ path }) => path[0]));
}

function isWrongDay(dueOn: string, timezone: string): boolean {
  return !isAllowedDueOn(dueOn, calendarDayInTimeZone(new Date(), timezone));
}

// WHY: a day that has already passed may stay when only the rest of the follow-up changes.
export function readFollowUp(
  values: FollowUpFormValues,
  saved: FollowUpView | undefined,
  timezone: string,
): { input: FollowUpFormValues; wrong: WrongFields } {
  const wrong = wrongFields(plannedFollowUpSchema.safeParse(values).error);
  if (values.dueOn !== saved?.dueOn && isWrongDay(values.dueOn, timezone)) {
    wrong.add("dueOn");
  }
  return { input: values, wrong };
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
  const hasEntry = text.trim() !== "";
  const hasNext = nextOn !== "" || nextNote.trim() !== "";
  const next = { dueOn: nextOn, note: nextNote };
  const wrong = hasNext
    ? wrongFields(nextFollowUpSchema.safeParse(next).error)
    : new Set<PropertyKey | undefined>();
  if (hasNext && isWrongDay(nextOn, timezone)) {
    wrong.add("dueOn");
  }
  if (hasEntry && !entryTextSchema.safeParse(text).success) {
    wrong.add("text");
  }
  return {
    input: {
      outcome: "done" as const,
      ...(hasEntry && { entry: { kind, text } }),
      ...(hasNext && { next }),
    },
    wrong,
  };
}
