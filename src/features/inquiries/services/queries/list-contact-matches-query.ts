import "server-only";

import { companyScope, personScope } from "@/features/contacts/api";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { ContactMatch } from "../../contracts/inquiry.types";
import { nameOfPerson } from "../person-name";

const MATCHES_MAX = 10;

export async function listContactMatchesQuery(
  email: string,
): Promise<ContactMatch[]> {
  throw new Error("not implemented");
}
