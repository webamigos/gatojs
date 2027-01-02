import { z } from "zod";
import { entryKindSchema } from "../contracts/entry.schemas";
import type { EntryPage } from "../contracts/entry.types";
import type { EntryParties } from "./entry-form-values";

const named = z.object({ id: z.string(), name: z.string() }).nullable();

const pageSchema = z.object({
  entries: z.array(
    z.object({
      id: z.string(),
      version: z.string(),
      kind: entryKindSchema,
      text: z.string(),
      occurredAt: z.string(),
      authorName: z.string(),
      canChange: z.boolean(),
      company: named,
      person: named,
    }),
  ),
  nextCursor: z.string().nullable(),
});

export async function fetchEntries(
  about: EntryParties,
  cursor: string,
): Promise<EntryPage> {
  const query = new URLSearchParams({ ...about, cursor });
  const response = await fetch(`/api/contacts/entries?${query}`, {
    redirect: "error",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Entries request failed: ${response.status}`);
  }
  return pageSchema.parse(await response.json());
}
