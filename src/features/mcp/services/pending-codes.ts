import type { prisma } from "@/shared/lib/prisma";
import { authorizationCodeSchema } from "../contracts/authorization-code.schemas";
import type { GrantScope } from "../contracts/grant.types";

export type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

const CODE_VALUE_START = '{"type":"authorization_code",';

function jsonFields({ userId, clientId, organizationId }: GrantScope) {
  const fields = Object.entries({
    userId,
    client_id: clientId,
    referenceId: organizationId,
  });
  return fields
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`);
}

function isInScope(value: string, scope: GrantScope): boolean {
  const code = authorizationCodeSchema.safeParse(value);
  return (
    code.success &&
    (["userId", "clientId", "organizationId"] as const).every(
      (key) => scope[key] === undefined || scope[key] === code.data[key],
    )
  );
}

// WHY: the library keeps a code as JSON text in the table every sign-in feature shares. The text
// filter only narrows the rows; the parsed fields decide what is deleted.
export async function deletePendingCodes(
  tx: TransactionClient,
  scope: GrantScope,
): Promise<void> {
  const candidates = await tx.verification.findMany({
    where: {
      AND: [
        { value: { startsWith: CODE_VALUE_START } },
        ...jsonFields(scope).map((field) => ({ value: { contains: field } })),
      ],
    },
    select: { id: true, value: true },
  });
  const ids = candidates
    .filter(({ value }) => isInScope(value, scope))
    .map(({ id }) => id);
  if (ids.length > 0) {
    await tx.verification.deleteMany({ where: { id: { in: ids } } });
  }
}
