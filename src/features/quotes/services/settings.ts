import { z } from "zod";
import { recordVersion } from "@/shared/lib/commands/record-version";
import type { QuoteSettingsView } from "../contracts/quote.types";
import type { SettingsValues } from "../contracts/settings.schemas";
import type { QuoteClient, QuoteContext } from "./quote-client";

const consentSchema = z.record(z.string(), z.string().nullable());

const NOT_SET_YET: QuoteSettingsView = {
  version: null,
  approvalsOn: true,
  maxDiscountPercent: "0",
  validForDays: 30,
  linkDaysAfterEnd: 90,
  consentText: {},
};

export async function readSettings(
  db: QuoteClient,
  { organizationId }: Pick<QuoteContext, "organizationId">,
): Promise<QuoteSettingsView> {
  const row = await db.quoteSettings.findFirst({
    where: { organizationId },
    select: {
      updatedAt: true,
      approvalsOn: true,
      maxDiscountPercent: true,
      validForDays: true,
      linkDaysAfterEnd: true,
      consentText: true,
    },
  });
  if (row === null) {
    return NOT_SET_YET;
  }
  const { updatedAt, maxDiscountPercent, consentText, ...settings } = row;
  return {
    ...settings,
    version: recordVersion(updatedAt),
    maxDiscountPercent: maxDiscountPercent.toFixed(),
    consentText: consentSchema.parse(consentText),
  };
}

const PLAIN_FIELDS = [
  "approvalsOn",
  "maxDiscountPercent",
  "validForDays",
  "linkDaysAfterEnd",
] as const satisfies readonly (keyof SettingsValues)[];

function hasSameConsent(
  saved: QuoteSettingsView["consentText"],
  typed: QuoteSettingsView["consentText"],
): boolean {
  return Object.keys({ ...saved, ...typed }).every(
    (locale) => (saved[locale] ?? null) === (typed[locale] ?? null),
  );
}

export function changedSettings(
  saved: QuoteSettingsView,
  typed: SettingsValues,
): (keyof SettingsValues)[] {
  return [
    ...PLAIN_FIELDS.filter((field) => saved[field] !== typed[field]),
    ...(hasSameConsent(saved.consentText, typed.consentText)
      ? []
      : (["consentText"] as const)),
  ];
}
