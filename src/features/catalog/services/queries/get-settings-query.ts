import "server-only";

import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { CatalogSettingsView } from "../../contracts/catalog.types";
import { readSettings } from "../settings";

export async function getSettingsQuery(): Promise<CatalogSettingsView> {
  const context = await requirePermission("catalog.view");
  const { defaultMinMarginPercent, ...settings } = await readSettings(
    prisma,
    context,
  );
  return can(context, "catalog.view-costs")
    ? { ...settings, defaultMinMarginPercent }
    : settings;
}
