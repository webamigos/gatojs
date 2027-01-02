import {
  createCompanySchema,
  OTHER_IDENTIFIER,
} from "../contracts/company.schemas";
import type { CompanyFields } from "../contracts/company.types";

type FormField = Exclude<keyof CompanyFields, "identifierType">;

export type CompanyFormValues = Record<FormField, string>;

const FORM_FIELDS = [
  "name",
  "identifierValue",
  "country",
  "ownerId",
  "groupId",
  "street",
  "postalCode",
  "city",
  "email",
  "phone",
  "website",
] as const satisfies readonly FormField[];

export function companyFormValues(
  company: CompanyFields | undefined,
): CompanyFormValues {
  return Object.fromEntries(
    FORM_FIELDS.map((field) => [field, company?.[field] ?? ""]),
  ) as CompanyFormValues;
}

export function companyInput({
  identifierValue: typedNumber,
  ownerId,
  groupId,
  ...fields
}: CompanyFormValues) {
  const identifierValue = typedNumber.trim() || null;
  return {
    ...fields,
    ownerId: ownerId || null,
    groupId: groupId || null,
    identifierType: identifierValue === null ? null : OTHER_IDENTIFIER,
    identifierValue,
  };
}

export function wrongCompanyFields(values: CompanyFormValues): FormField[] {
  const { error } = createCompanySchema.safeParse(companyInput(values));
  const wrong = new Set(error?.issues.map(({ path }) => path[0]));
  return FORM_FIELDS.filter((field) => wrong.has(field));
}
