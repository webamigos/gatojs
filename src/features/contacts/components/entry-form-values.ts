import { addEntrySchema } from "../contracts/entry.schemas";
import type { EntryKind, EntryView } from "../contracts/entry.types";
import { localMoment, momentOf, type LocalMoment } from "./local-moment";
import { isCalendarDay } from "@/shared/lib/timezone";

export type EntryParties = { companyId: string } | { personId: string };

export interface EntryFormValues extends LocalMoment {
  kind: EntryKind;
  text: string;
  companyId: string | null;
  personId: string | null;
}

export function entryValues(
  entry: EntryView | undefined,
  about: EntryParties,
  timezone: string,
): EntryFormValues {
  throw new Error("not implemented");
}

// WHY: without a change of the time the server keeps the exact moment, with its seconds.


export function readEntry(
  values: EntryFormValues,
  initial: LocalMoment,
  timezone: string,
) {
  throw new Error("not implemented");
}
