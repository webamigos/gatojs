import {
  requireCompany,
  requirePerson,
  requirePersonOfCompany,
} from "@/features/contacts/api";
import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import type { CommandEmit } from "@/shared/lib/commands/define-command";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";

export interface Contact {
  personId: string;
  companyId: string | null;
}

// WHY: two people can add the same sender at once. The second waits here, and then sees the person
// that the first one linked.
export async function lockUnlinkedInquiry(
  tx: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
  id: string,
): Promise<void> {
  throw new Error("not implemented");
}

export async function requireContact(
  tx: DataScopeClient,
  context: PersonContext,
  { personId, companyId }: Contact,
): Promise<void> {
  throw new Error("not implemented");
}

export async function saveContact(
  tx: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
  emit: CommandEmit<"inquiries.contact-linked">,
  { id, personId, companyId }: Contact & { id: string },
): Promise<void> {
  throw new Error("not implemented");
}
