import { addEntrySchema } from "../contracts/entry.schemas";
import type { EntryKind, EntryView } from "../contracts/entry.types";
import { isAllowedDueOn } from "../contracts/follow-up-day";
import { localMoment, momentOf, type LocalMoment } from "./local-moment";
import { calendarDayInTimeZone, isCalendarDay } from "@/shared/lib/timezone";

export type EntryParties = { companyId: string } | { personId: string };

export interface EntryFormValues extends LocalMoment {
  kind: EntryKind;
  text: string;
  companyId: string | null;
  personId: string | null;
  comeBackOn: string;
  reasonId: string | null;
}

const NO_FOLLOW_UP = { comeBackOn: "", reasonId: null };

export function entryValues(
  entry: EntryView | undefined,
  about: EntryParties,
  timezone: string,
): EntryFormValues {
  const moment = localMoment(
    entry === undefined ? new Date() : new Date(entry.occurredAt),
    timezone,
  );
  return entry === undefined
    ? {
        ...moment,
        ...NO_FOLLOW_UP,
        kind: "note",
        text: "",
        companyId: null,
        personId: null,
        ...about,
      }
    : {
        ...moment,
        ...NO_FOLLOW_UP,
        kind: entry.kind,
        text: entry.text,
        companyId: entry.company?.id ?? null,
        personId: entry.person?.id ?? null,
      };
}

// WHY: without a change of the time the server keeps the exact moment, with its seconds.
function typedMoment(
  { day, time }: EntryFormValues,
  initial: LocalMoment,
  timezone: string,
): { occurredAt?: string } | null {
  if (day === initial.day && time === initial.time) {
    return {};
  }
  const moment = isCalendarDay(day) ? momentOf({ day, time }, timezone) : null;
  return moment && { occurredAt: moment.toISOString() };
}

// WHY: the follow-up has no note of its own here. The text of the entry says what happened.
function plannedWith({ comeBackOn, reasonId }: EntryFormValues) {
  return comeBackOn === ""
    ? {}
    : { followUp: { dueOn: comeBackOn, reasonId, note: null } };
}

export function readEntry(
  values: EntryFormValues,
  initial: LocalMoment,
  timezone: string,
) {
  const { kind, text, companyId, personId } = values;
  const moment = typedMoment(values, initial, timezone);
  const input = {
    kind,
    text,
    companyId,
    personId,
    ...moment,
    ...plannedWith(values),
  };
  const { error } = addEntrySchema.safeParse(input);
  const wrong = new Set((error?.issues ?? []).map(({ path }) => path[0]));
  if (moment === null) {
    wrong.add("occurredAt");
  }
  const today = calendarDayInTimeZone(new Date(), timezone);
  if (values.comeBackOn !== "" && !isAllowedDueOn(values.comeBackOn, today)) {
    wrong.add("followUp");
  }
  return { input, wrong };
}
