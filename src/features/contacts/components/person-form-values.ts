import { personFieldsSchema } from "../contracts/person.schemas";
import type { PersonFields } from "../contracts/person.types";

export type PersonFormValues = Record<keyof PersonFields, string>;

const FORM_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "street",
  "postalCode",
  "city",
  "country",
] as const satisfies readonly (keyof PersonFields)[];

export function personFormValues(
  person: PersonFields | undefined,
): PersonFormValues {
  return Object.fromEntries(
    FORM_FIELDS.map((field) => [field, person?.[field] ?? ""]),
  ) as PersonFormValues;
}

export function wrongPersonFields(
  values: PersonFormValues,
): (keyof PersonFields)[] {
  const { error } = personFieldsSchema.safeParse(values);
  const wrong = new Set(error?.issues.map(({ path }) => path[0]));
  return FORM_FIELDS.filter((field) => wrong.has(field));
}
