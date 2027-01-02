import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { TaxRateView } from "../../contracts/catalog.types";
import { listTaxRates } from "../tax-rates";

export async function listTaxRatesQuery(): Promise<TaxRateView[]> {
  const context = await requirePermission("catalog.view");
  return listTaxRates(prisma, context);
}
