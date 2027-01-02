import "server-only";

import { catalogDefaults, listTaxRates } from "@/features/catalog/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { FormChoices } from "../../contracts/quote.types";
import { readSettings } from "../settings";
import { usualLastDay } from "../validity";

export async function getFormChoicesQuery(): Promise<FormChoices> {
  const context = await requirePermission("quotes.edit");
  const [defaults, rates, { validForDays }] = await Promise.all([
    catalogDefaults(prisma, context),
    listTaxRates(prisma, context),
    readSettings(prisma, context),
  ]);
  return {
    today: calendarDayInTimeZone(new Date(), context.timezone),
    validUntil: usualLastDay(context, validForDays),
    ownerId: context.serviceMode ? null : context.userId,
    currency: defaults.currency,
    taxRateId: defaults.taxRateId,
    taxRates: rates.map(({ id, name }) => ({ value: id, label: name })),
  };
}
