import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { dateColumnToDay } from "@/shared/lib/timezone";
import { partiesOf } from "./parties";
import { lockPerson } from "./person-lock";
import { refusal } from "./refusal";

const NOT_FOUND = "core.record-not-found";

// WHY: a follow-up is on a list only while its company and its person are active and visible,
// and only then can it be changed.
export async function findFollowUpToChange(
  tx: DataScopeClient,
  context: OrgContext,
  { id, version }: { id: string; version: string },
) {
  throw new Error("not implemented");
}
