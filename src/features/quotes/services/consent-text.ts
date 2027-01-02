import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/config";
import type { Buyer } from "../contracts/buyer.schemas";
import { readSettings } from "./settings";
import type { QuoteClient, QuoteContext } from "./quote-client";

export async function consentText(
  db: QuoteClient,
  context: Pick<QuoteContext, "organizationId">,
  { locale, buyer }: { locale: Locale; buyer: Pick<Buyer, "kind"> },
): Promise<string> {
  const { consentText: texts } = await readSettings(db, context);
  const own = texts[locale];
  if (own) {
    return own;
  }
  const t = await getTranslations({ locale, namespace: "quotes" });
  return t(
    buyer.kind === "person" ? "answer-consent-private" : "answer-consent",
  );
}
