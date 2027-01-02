import type { PersonContext } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { DomainError } from "@/shared/utils/error-handling";

export type QuoteClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export type QuoteContext = PersonContext & Pick<OrgContext, "timezone">;

export function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}

export function lockQuote(
  tx: QuoteClient,
  { organizationId }: Pick<OrgContext, "organizationId">,
  quoteId: string,
): Promise<void> {
  return lockForOrganization(tx, organizationId, `quote:${quoteId}`);
}
