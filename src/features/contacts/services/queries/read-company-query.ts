import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { ReadCompany } from "../../contracts/contacts-for-ai.schemas";
import { getCompanyQuery } from "./get-company-query";
import { listCompanyPeopleQuery } from "./list-company-people-query";

export async function readCompanyQuery({
  id,
}: {
  id: string;
}): Promise<ReadCompany> {
  throw new Error("not implemented");
}
