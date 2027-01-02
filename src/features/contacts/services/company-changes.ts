import type { CompanyFields } from "../contracts/company.types";

export const COMPANY_FIELDS = {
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
  ownerId: true,
  groupId: true,
} as const satisfies Record<keyof CompanyFields, true>;

const FIELD_NAMES = Object.keys(COMPANY_FIELDS) as (keyof CompanyFields)[];

export function changedCompanyFields(
  saved: CompanyFields,
  typed: Partial<CompanyFields>,
): (keyof CompanyFields)[] {
  return FIELD_NAMES.filter(
    (field) => typed[field] !== undefined && typed[field] !== saved[field],
  );
}
