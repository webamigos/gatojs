import type { FlagTransaction } from "./save-flag-change";

export interface OrganizationValue {
  value: "default" | "on" | "off";
  note: string | null;
}

export const NO_ORGANIZATION_VALUE: OrganizationValue = {
  value: "default",
  note: null,
};

export async function readOrganizationValue(
  tx: FlagTransaction,
  organizationId: string,
  key: string,
): Promise<OrganizationValue> {
  const saved = await tx.featureFlagOrganizationValue.findUnique({
    where: { organizationId_key: { organizationId, key } },
    select: { enabled: true, note: true },
  });
  return saved === null
    ? NO_ORGANIZATION_VALUE
    : { value: saved.enabled ? "on" : "off", note: saved.note };
}

export async function writeOrganizationValue(
  tx: FlagTransaction,
  {
    organizationId,
    key,
    updatedById,
    next: { value, note },
  }: {
    organizationId: string;
    key: string;
    updatedById: string;
    next: OrganizationValue;
  },
): Promise<void> {
  const where = { organizationId_key: { organizationId, key } };
  if (value === "default") {
    await tx.featureFlagOrganizationValue.delete({ where });
    return;
  }
  const saved = { enabled: value === "on", note, updatedById };
  await tx.featureFlagOrganizationValue.upsert({
    where,
    create: { organizationId, key, ...saved },
    update: saved,
  });
}
