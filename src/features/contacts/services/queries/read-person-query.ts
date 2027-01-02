import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { ReadPerson } from "../../contracts/contacts-for-ai.schemas";
import { getPersonQuery } from "./get-person-query";

export async function readPersonQuery({
  id,
}: {
  id: string;
}): Promise<ReadPerson> {
  throw new Error("not implemented");
}
