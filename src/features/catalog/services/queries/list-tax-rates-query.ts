import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { TaxRateView } from "../../contracts/catalog.types";

export async function listTaxRatesQuery(): Promise<TaxRateView[]> {
  const { organizationId } = await requirePermission("catalog.view");
  const rates = await prisma.taxRate.findMany({
    where: { organizationId, archivedAt: null },
    select: { id: true, name: true, percent: true },
    orderBy: [{ percent: "desc" }, { name: "asc" }, { id: "asc" }],
  });
  return rates.map((rate) => ({ ...rate, percent: rate.percent.toFixed() }));
}
