"use server";

import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { countMembers } from "./count-members";

export async function countInAction(
  _previous: string,
  formData: FormData,
): Promise<string> {
  await getOrgContext();
  const members = await countMembers(String(formData.get("organization")));
  revalidatePath("/", "layout");
  return members;
}

export async function countInScopedAction(
  _previous: string,
  formData: FormData,
): Promise<string> {
  const context = await getOrgContext();
  const members = await runInRequestOrganization(context, () =>
    countMembers(String(formData.get("organization"))),
  );
  revalidatePath("/", "layout");
  return members;
}
