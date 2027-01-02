import "server-only";

import { companyScope, personScope } from "@/features/contacts/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { toRecord } from "@/shared/lib/list/list-params";
import { prisma } from "@/shared/lib/prisma";
import type { NewCustomer } from "../../contracts/quote.types";
import { nameOfPerson } from "../customer";

// WHY: the ids come from a link, so a wrong one gives an empty form and never an error.
export async function getNewCustomerQuery(
  input: unknown,
): Promise<NewCustomer | null> {
  throw new Error("not implemented");
}
