import type { Prisma } from "@/generated/prisma/client";
import { containsText } from "@/shared/lib/list/search-text";
import type { PersonFields } from "../contracts/person.types";

export const PERSON_FIELDS = {
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
} as const satisfies Record<keyof PersonFields, true>;

export const PERSON_NAME_FIELDS = {
  firstName: true,
  lastName: true,
} as const satisfies Partial<Record<keyof PersonFields, true>>;

export const ERASED_PERSON_FIELDS: PersonFields = {
  firstName: null,
  lastName: null,
  email: null,
  phone: null,
};

const FIELD_NAMES = Object.keys(PERSON_FIELDS) as (keyof PersonFields)[];

export function personFieldsOf({
  firstName,
  lastName,
  email,
  phone,
}: PersonFields): PersonFields {
  return { firstName, lastName, email, phone };
}

export function changedPersonFields(
  saved: PersonFields,
  typed: PersonFields,
): (keyof PersonFields)[] {
  return FIELD_NAMES.filter((field) => typed[field] !== saved[field]);
}

export function personName({
  firstName,
  lastName,
}: Pick<PersonFields, "firstName" | "lastName">): string | null {
  return [firstName, lastName].filter(Boolean).join(" ") || null;
}

export function nameToType({
  firstName,
  lastName,
}: Pick<PersonFields, "firstName" | "lastName">): string | null {
  return lastName ?? firstName;
}

// WHY: people type "Anna Nowak" and "Nowak Anna", so every word must be somewhere in the person.
export function personSearchWhere(text: string): Prisma.PersonWhereInput {
  return {
    AND: text.split(/\s+/).map((word) => ({
      OR: [
        { firstName: containsText(word) },
        { lastName: containsText(word) },
        { email: containsText(word) },
      ],
    })),
  };
}

export function personOrder(
  direction: Prisma.SortOrder,
): Prisma.PersonOrderByWithRelationInput[] {
  return [
    { lastName: { sort: direction, nulls: "last" } },
    { firstName: { sort: direction, nulls: "last" } },
    { id: "asc" },
  ];
}
