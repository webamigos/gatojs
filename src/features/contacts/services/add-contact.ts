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
  throw new Error("not implemented");
}

export async function addPerson(
  tx: DataScopeClient,
  context: PersonContext,
  emit: CommandEmit<"contacts.person-created" | "contacts.person-linked">,
  { company, ...fields }: NewPerson,
): Promise<{ id: string }> {
  throw new Error("not implemented");
}
