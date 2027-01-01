import { recordVersion } from "@/shared/lib/commands/record-version";
import type { CatalogClient, CatalogContext } from "./catalog-client";

export interface SettingsValues {
  currency: string;
  defaultTaxRateId: string | null;
  defaultUnitId: string | null;
  defaultMinMarginPercent: string | null;
}

export interface SavedSettings extends Omit<SettingsValues, "currency"> {
  version: string | null;
  currency: string | null;
}

const NOT_SET_YET: SavedSettings = {
  version: null,
  currency: null,
  defaultTaxRateId: null,
  defaultUnitId: null,
  defaultMinMarginPercent: null,
};

// WHY: the result has the lowest margin, so a query may pass it on only with catalog.view-costs.
export async function readSettings(
  db: CatalogClient,
  { organizationId }: CatalogContext,
): Promise<SavedSettings> {
  const row = await db.catalogSettings.findFirst({
    where: { organizationId },
    select: {
      updatedAt: true,
      currency: true,
      defaultTaxRateId: true,
      defaultUnitId: true,
      defaultMinMarginPercent: true,
    },
  });
  if (row === null) {
    return NOT_SET_YET;
  }
  const { updatedAt, defaultMinMarginPercent, ...settings } = row;
  return {
    ...settings,
    version: recordVersion(updatedAt),
    defaultMinMarginPercent: defaultMinMarginPercent?.toFixed() ?? null,
  };
}

const FIELDS = [
  "currency",
  "defaultTaxRateId",
  "defaultUnitId",
  "defaultMinMarginPercent",
] as const satisfies readonly (keyof SettingsValues)[];

export function changedSettings(
  saved: SavedSettings,
  typed: SettingsValues,
): (keyof SettingsValues)[] {
  return FIELDS.filter((field) => saved[field] !== typed[field]);
}
