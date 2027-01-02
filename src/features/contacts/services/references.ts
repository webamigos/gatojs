import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { isId } from "@/shared/lib/ids";
import type { CompanyForReference } from "../contracts/company.types";
import type { PersonForReference } from "../contracts/person.types";
import { companyScope } from "./company-scope";
import { PERSON_FIELDS, personFieldsOf, personName } from "./person-fields";
import { lockPerson } from "./person-lock";
import { personScope } from "./person-scope";
import { refusal } from "./refusal";

export async function requireCompany(
  tx: DataScopeClient,
  context: PersonContext,
  companyId: string,
  { mayBeArchived = false }: { mayBeArchived?: boolean } = {},
): Promise<CompanyForReference> {
  const company = isId(companyId)
    ? await tx.company.findFirst({
        where: companyScope.where(context, {
          organizationId: context.organizationId,
          id: companyId,
          archivedAt: mayBeArchived ? anyArchiveState : null,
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
          groupId: true,
        },
      })
    : null;
  if (company === null) {
    throw refusal("contacts.company-not-found");
  }
  return company;
}

export async function requirePerson(
  tx: DataScopeClient,
  context: PersonContext,
  personId: string,
): Promise<PersonForReference> {
  if (!isId(personId)) {
    throw refusal("contacts.person-not-found");
  }
  await lockPerson(tx, context, personId);
  const found = await tx.person.findFirst({
    where: personScope.where(context, {
      organizationId: context.organizationId,
      id: personId,
      archivedAt: anyArchiveState,
    }),
    select: { ...PERSON_FIELDS, id: true, archivedAt: true, erasedAt: true },
  });
  if (found?.erasedAt) {
    throw refusal("contacts.person-erased");
  }
  if (found === null || found.archivedAt !== null) {
    throw refusal("contacts.person-not-found");
  }
  return {
    ...personFieldsOf(found),
    id: found.id,
    name: personName(found) ?? "",
  };
}

export async function requirePersonOfCompany(
  tx: DataScopeClient,
  context: PersonContext,
  { personId, companyId }: { personId: string; companyId: string },
): Promise<PersonForReference> {
  const person = await requirePerson(tx, context, personId);
  const link = await tx.companyPerson.findFirst({
    where: { organizationId: context.organizationId, personId, companyId },
    select: { id: true },
  });
  if (link === null) {
    throw refusal("contacts.person-not-linked");
  }
  return person;
}

export async function requireGroup(
  tx: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
  groupId: string,
): Promise<{ id: string; name: string }> {
  const group = isId(groupId)
    ? await tx.companyGroup.findFirst({
        where: { id: groupId, organizationId },
        select: { id: true, name: true },
      })
    : null;
  if (group === null) {
    throw refusal("contacts.group-not-found");
  }
  return group;
}

export async function assertGroupExists(
  tx: DataScopeClient,
  context: Pick<PersonContext, "organizationId">,
  groupId: string | null | undefined,
): Promise<void> {
  if (groupId) {
    await requireGroup(tx, context, groupId);
  }
}

export function listGroups(
  db: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
): Promise<{ id: string; name: string }[]> {
  return db.companyGroup.findMany({
    where: { organizationId },
    select: { id: true, name: true },
    orderBy: [{ nameKey: "asc" }, { id: "asc" }],
  });
}
