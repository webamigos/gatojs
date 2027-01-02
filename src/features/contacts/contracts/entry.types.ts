import type { z } from "zod";
import type { entryKindSchema } from "./entry.schemas";

export type EntryKind = z.infer<typeof entryKindSchema>;

export interface EntryView {
  id: string;
  version: string;
  kind: EntryKind;
  text: string;
  occurredAt: string;
  authorName: string;
  canChange: boolean;
  company: { id: string; name: string } | null;
  person: { id: string; name: string } | null;
}

export interface EntryPage {
  entries: EntryView[];
  nextCursor: string | null;
}
