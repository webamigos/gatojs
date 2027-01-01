import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import { withinMillisecond } from "@/shared/lib/commands/record-version";
import { refusal } from "./refusal";

interface PrimaryPerson {
  companyId: string;
  personId: string | null;
}

// WHY: the version of the company stays, because the main person is not a field of its form.
// Otherwise choosing one would make the person lose what they typed there.
export async function savePrimaryPerson(
  tx: DataScopeClient,
  { organizationId }: Pick<PersonContext, "organizationId">,
  { companyId, personId }: PrimaryPerson,
): Promise<void> {
  const active = { id: companyId, organizationId, archivedAt: null };
  const { updatedAt } = await tx.company.findFirstOrThrow({
    where: active,
    select: { updatedAt: true },
  });
  const { count } = await tx.company.updateMany({
    where: { ...active, updatedAt: withinMillisecond(updatedAt) },
    data: { primaryPersonId: personId, updatedAt },
  });
  if (count === 0) {
    throw refusal("core.record-changed");
  }
}
