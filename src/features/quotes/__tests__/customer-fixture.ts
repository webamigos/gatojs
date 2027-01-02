import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SharedQuotePage from "@/app/[locale]/(shared)/shared/quotes/[token]/page";
import coreEnglish from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import { withShareLink } from "@/features/share-links/server";
import { createToken } from "@/features/share-links/services/token";
import { TestIntlProvider } from "@/test/intl";
import english from "../i18n/en.json";
import polish from "../i18n/pl.json";
import { customerQuote } from "../services/customer-quote";
import { savedItem, type ApprovalWorld } from "./approval-fixture";
import { SAVED_AT, seedQuote, signOut } from "./quotes-fixture";
import { NORTHWIND_BUYER, seedLinkTo } from "./send-fixture";

const MESSAGES = {
  en: { ...coreEnglish, quotes: english },
  pl: { ...corePolish, quotes: polish },
};

type Language = keyof typeof MESSAGES;
type Content = NonNullable<Parameters<typeof seedQuote>[3]>;

export const PAGE_TEXTS = {
  introduction: "Good morning",
  terms: "Paid in 14 days",
};

export function customerItems(world: ApprovalWorld): Content["items"] {
  return [
    savedItem(world, null, {
      position: 1,
      name: "Delivery",
      unitPrice: "50",
      net: "50",
      listPrice: null,
      priceListName: null,
      taxRateId: world.inA.reduced,
      taxRateName: "Reduced",
      taxPercent: "8.5",
    }),
    savedItem(world, world.goods.x, {
      position: 0,
      code: "GOODS-X",
      name: "Cable",
      description: "Copper",
      quantity: "2.5",
      discountPercent: "10",
      net: "225",
    }),
  ];
}

export function seedForCustomer(
  world: ApprovalWorld,
  version: Content["version"] = {},
  quote: Content["quote"] = {},
): Promise<{ id: string; versionId: string }> {
  return seedQuote(world.orgA, world.own, "Q/1/2027", {
    quote: {
      ownerId: world.marek.id,
      personId: world.own.anna,
      ...quote,
    },
    version: {
      versionNumber: 7,
      status: "sent",
      sentAt: SAVED_AT,
      buyer: NORTHWIND_BUYER,
      ...PAGE_TEXTS,
      net: "275",
      tax: "56",
      gross: "331",
      ...version,
    },
    items: customerItems(world),
  });
}

export async function linkFor(
  organizationId: string,
  versionId: string,
  fields: Parameters<typeof seedLinkTo>[2] = {},
): Promise<string> {
  const { token, tokenHash } = createToken(organizationId);
  await seedLinkTo(organizationId, versionId, {
    tokenHash,
    expiresAt: new Date("2030-01-01T00:00:00.000Z"),
    ...fields,
  });
  return token;
}

export function dataBehind(token: string) {
  signOut();
  return withShareLink(
    { token, target: "quotes.version" },
    ({ organizationId, targetId }) =>
      customerQuote({ organizationId, versionId: targetId }),
  );
}

export function pageBehind(
  token: string,
  locale: Language = "en",
): Promise<ReactNode> {
  signOut();
  return SharedQuotePage({ params: Promise.resolve({ locale, token }) });
}

export function htmlOf(page: ReactNode, locale: Language = "en"): string {
  return renderToStaticMarkup(
    TestIntlProvider({
      locale,
      messages: MESSAGES[locale],
      timeZone: "UTC",
      children: page,
    }),
  );
}

export function textOf(html: string): string {
  return html
    .replaceAll(/<[^>]*>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll(/\s+/g, " ");
}
