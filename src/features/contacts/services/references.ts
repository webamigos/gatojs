import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import { isId } from "@/shared/lib/ids";
import { DomainError } from "@/shared/utils/error-handling";
import type { CompanyForReference } from "../contracts/company.types";
import { companyScope } from "./company-scope";

const COMPANY_NOT_FOUND = "contacts.company-not-found";

export async function requireCompany(
  tx: DataScopeClient,
  context: PersonContext,
  companyId: string,
): Promise<CompanyForReference> {
  const company = isId(companyId)
    ? await tx.company.findFirst({
        where: companyScope.where(context, {
          organizationId: context.organizationId,
          id: companyId,
          archivedAt: null,
        }),
        select: {
          id: true,
          name: true,
          country: true,
          identifierType: true,
          identifierValue: true,
          street: true,
          postalCode: true,
          city: true,
          email: true,
          phone: true,
          website: true,
        },
      })
    : null;
  if (company === null) {
    throw new DomainError(COMPANY_NOT_FOUND, { code: COMPANY_NOT_FOUND });
  }
  return company;
}
