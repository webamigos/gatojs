import "server-only";

import { catalogDefaults, listTaxRates } from "@/features/catalog/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import {
  calendarDayInTimeZone,
  dateColumnToDay,
  dayToDateColumn,
} from "@/shared/lib/timezone";
import type { FormChoices } from "../../contracts/quote.types";
import { readSettings } from "../settings";

function daysLater(day: string, days: number): string {
  const date = dayToDateColumn(day);
  date.setUTCDate(date.getUTCDate() + days);
  return dateColumnToDay(date);
}

export async function getFormChoicesQuery(): Promise<FormChoices> {
  const context = await requirePermission("quotes.edit");
  const [defaults, rates, { validForDays }] = await Promise.all([
    catalogDefaults(prisma, context),
    listTaxRates(prisma, context),
    readSettings(prisma, context),
  ]);
  const today = calendarDayInTimeZone(new Date(), context.timezone);
  return {
    today,
    validUntil: daysLater(today, validForDays),
    ownerId: context.serviceMode ? null : context.userId,
    currency: defaults.currency,
    taxRateId: defaults.taxRateId,
    taxRates: rates.map(({ id, name }) => ({ value: id, label: name })),
  };
}
