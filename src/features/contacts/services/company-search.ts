import type { Prisma } from "@/generated/prisma/client";
import { containsText } from "@/shared/lib/list/search-text";

export function companySearchWhere(
  search: string | undefined,
): Prisma.CompanyWhereInput {
  if (search === undefined) {
    return {};
  }
  const text = containsText(search);
  return {
    OR: [
      { name: text },
      { identifierValue: text },
      { city: text },
      { email: text },
    ],
  };
}
