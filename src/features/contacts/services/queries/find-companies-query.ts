import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { rowsOfWindow, toOffsetPage } from "@/shared/lib/list/offset-window";
import { prisma } from "@/shared/lib/prisma";
import type {
  FindCompaniesInput,
  FoundCompanies,
} from "../../contracts/contacts-for-ai.schemas";
import { companyScope } from "../company-scope";
import { companySearchWhere } from "../company-search";

export async function findCompaniesQuery({
  search,
  ...window
}: FindCompaniesInput): Promise<FoundCompanies> {
  throw new Error("not implemented");
}
