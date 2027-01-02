import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import type { CommandEmit } from "@/shared/lib/commands/define-command";
import type { createCompanySchema } from "../contracts/company.schemas";
import type { TypedPersonFields } from "../contracts/person.types";
import type { z } from "zod";
import { assertOwnerIsMember } from "./company-owner";
import { emailDomainOf } from "./email-domain";
import { personFieldsOf } from "./person-fields";
import { assertGroupExists, requireCompany } from "./references";
import { refuseBrokenConstraint } from "./refusal";

type NewCompany = z.output<typeof createCompanySchema>;

interface NewPerson extends TypedPersonFields {
  company?: { id: string; jobTitle: string | null };
}

export async function addCompany(
  tx: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
  emit: CommandEmit<"contacts.company-created">,
  fields: NewCompany,
): Promise<{ id: string }> {
  await assertOwnerIsMember(tx, organizationId, fields.ownerId);
  await assertGroupExists(tx, { organizationId }, fields.groupId);
  const { email = null, website = null } = fields;
  const { id } = await refuseBrokenConstraint(
    "reference",
    "contacts.group-not-found",
    () =>
      tx.company.create({
        data: {
          ...fields,
          organizationId,
          emailDomain: emailDomainOf({ email, website }),
        },
        select: { id: true },
      }),
  );
  await emit("contacts.company-created", { companyId: id }, { tx });
  return { id };
}

export async function addPerson(
  tx: DataScopeClient,
  context: PersonContext,
  emit: CommandEmit<"contacts.person-created" | "contacts.person-linked">,
  { company, ...fields }: NewPerson,
): Promise<{ id: string }> {
  const { organizationId } = context;
  const { id } = await tx.person.create({
    data: { ...personFieldsOf(fields), organizationId },
    select: { id: true },
  });
  await emit("contacts.person-created", { personId: id }, { tx });
  if (company !== undefined) {
    const { id: companyId } = await requireCompany(tx, context, company.id);
    await tx.companyPerson.create({
      data: {
        organizationId,
        companyId,
        personId: id,
        jobTitle: company.jobTitle,
      },
    });
    await emit("contacts.person-linked", { companyId, personId: id }, { tx });
  }
  return { id };
}
