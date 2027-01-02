import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { companyScope } from "./company-scope";
import { canChangeEntry } from "./entry-rules";
import { personScope } from "./person-scope";
import { refusal } from "./refusal";

// WHY: an entry has no scope of its own. Who sees its company or its person sees the entry.
export async function findEntryToChange(
  tx: DataScopeClient,
  context: OrgContext,
  { id, version }: { id: string; version: string },
) {
  throw new Error("not implemented");
}
