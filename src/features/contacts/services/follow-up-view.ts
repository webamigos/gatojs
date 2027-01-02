import type { Prisma } from "@/generated/prisma/client";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { dateColumnToDay } from "@/shared/lib/timezone";
import type { FollowUpView } from "../contracts/follow-up.types";
import { companyScope } from "./company-scope";
import { followUpState } from "./follow-up-rules";
import { PERSON_NAME_FIELDS, personName } from "./person-fields";
import { personScope } from "./person-scope";

const CHECKED = "visibleFollowUps leaves only what this person may see";

export const FOLLOW_UP_FIELDS = {
  id: true,
  updatedAt: true,
  dueOn: true,
  note: true,
  reason: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true } },
  company: {
    select: { ...companyScope.every(CHECKED), id: true, name: true },
  },
  person: {
    select: { ...personScope.every(CHECKED), ...PERSON_NAME_FIELDS, id: true },
  },
} satisfies Prisma.FollowUpSelect;

export const FOLLOW_UP_ROW_FIELDS = {
  ...FOLLOW_UP_FIELDS,
  company: {
    select: {
      ...companyScope.every(CHECKED),
      id: true,
      name: true,
      phone: true,
    },
  },
  person: {
    select: {
      ...personScope.every(CHECKED),
      ...PERSON_NAME_FIELDS,
      id: true,
      phone: true,
    },
  },
} satisfies Prisma.FollowUpSelect;

type FollowUpFields = Prisma.FollowUpGetPayload<{
  select: typeof FOLLOW_UP_FIELDS;
}>;

interface DueRow {
  id: string;
  dueOn: Date;
}

export function byDay(one: DueRow, other: DueRow): number {
  return (
    one.dueOn.getTime() - other.dueOn.getTime() || (one.id < other.id ? -1 : 1)
  );
}

export function toFollowUpView(
  {
    id,
    updatedAt,
    dueOn,
    note,
    reason,
    assignee,
    company,
    person,
  }: FollowUpFields,
  today: string,
): FollowUpView {
  const day = dateColumnToDay(dueOn);
  return {
    id,
    version: recordVersion(updatedAt),
    dueOn: day,
    state: followUpState(day, today),
    note,
    reason,
    assignee,
    company: company && { id: company.id, name: company.name },
    person: person && { id: person.id, name: personName(person) ?? "" },
  };
}
