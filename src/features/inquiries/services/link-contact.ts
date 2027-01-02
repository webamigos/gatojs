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

function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}

// WHY: two people can add the same sender at once. The second waits here, and then sees the person
// that the first one linked.
export async function lockUnlinkedInquiry(
  tx: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
  id: string,
): Promise<void> {
  await lockForOrganization(tx, organizationId, `inquiries.contact.${id}`);
  const inquiry = await tx.inquiry.findFirst({
    where: { id, organizationId },
    select: { personId: true },
  });
  if (inquiry === null) {
    throw refusal("inquiries.not-found");
  }
  if (inquiry.personId !== null) {
    throw refusal("inquiries.already-linked");
  }
}

export async function requireContact(
  tx: DataScopeClient,
  context: PersonContext,
  { personId, companyId }: Contact,
): Promise<void> {
  if (companyId === null) {
    await requirePerson(tx, context, personId);
    return;
  }
  await requireCompany(tx, context, companyId);
  await requirePersonOfCompany(tx, context, { personId, companyId });
}

export async function saveContact(
  tx: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
  emit: CommandEmit<"inquiries.contact-linked">,
  { id, personId, companyId }: Contact & { id: string },
): Promise<void> {
  await tx.inquiry.updateMany({
    where: { id, organizationId },
    data: { personId, companyId },
  });
  await emit(
    "inquiries.contact-linked",
    { inquiryId: id, personId, companyId },
    { tx },
  );
}
