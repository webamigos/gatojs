import { ADDRESS } from "@/features/contacts/__tests__/people-fixture";
import type { Prisma } from "@/generated/prisma/client";
import { savedItem, type ApprovalWorld } from "./approval-fixture";
import { linkFor } from "./customer-fixture";
import { SAVED_AT, seedPerson, seedQuote } from "./quotes-fixture";
import { changeQuote, seedApproved } from "./send-fixture";

function refused(code: string, error: string) {
  return { success: false, code, error };
}

export const BUYER_MISSING = refused(
  "quotes.buyer-missing",
  "Choose the customer of this quote",
);

export const PRIVATE_ENGLISH = "I accept this quote.";
export const PRIVATE_POLISH = "Akceptuję tę ofertę.";

export const ROUNDING_NOTE =
  "Tax is counted from the sum, so the items may differ from the total by a rounding.";

export const HOME_BUYER = {
  kind: "person",
  name: "Anna Nowak",
  identifierValue: null,
  street: "Lipowa 5",
  postalCode: "00-001",
  city: "Warszawa",
  country: "PL",
  person: null,
};

export const NAME_ONLY_BUYER = {
  kind: "person",
  name: "Anna Nowak",
  identifierValue: null,
  street: null,
  postalCode: null,
  city: null,
  country: null,
  person: null,
};

export const CONTACT_DATA = /anna\.home|555777/;
export const PERSONAL_DATA = /anna\.home|555777|Anna|Nowak|Lipowa|Warszawa/;

export interface PrivateQuote {
  id: string;
  versionId: string;
  personId: string;
}

export function seedHomeOwner(
  organizationId: string,
  fields: Parameters<typeof seedPerson>[1] = {},
): Promise<string> {
  return seedPerson(organizationId, {
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna.home@example.com",
    phone: "555777",
    ...ADDRESS,
    ...fields,
  });
}

export async function seedPrivateApproved(
  world: ApprovalWorld,
  person: Parameters<typeof seedPerson>[1] = {},
): Promise<PrivateQuote> {
  const personId = await seedHomeOwner(world.orgA, person);
  const quote = await seedApproved(world);
  await changeQuote(quote.id, { companyId: null, personId });
  return { ...quote, personId };
}

interface Priced {
  net: string;
  taxPercent: string;
}

interface SentSeed {
  buyer?: Prisma.InputJsonObject;
  currency?: string;
  status?: string;
  sums?: { net: string; tax: string; gross: string };
  items?: readonly Priced[];
}

export const TWO_SMALL_ITEMS = [
  { net: "0.33", taxPercent: "23" },
  { net: "0.33", taxPercent: "23" },
];
export const SMALL_SUMS = { net: "0.66", tax: "0.15", gross: "0.81" };

export async function seedPrivateSent(
  world: ApprovalWorld,
  {
    buyer = HOME_BUYER,
    currency = "PLN",
    status = "sent",
    sums = SMALL_SUMS,
    items = TWO_SMALL_ITEMS,
  }: SentSeed = {},
): Promise<PrivateQuote & { token: string }> {
  const personId = await seedHomeOwner(world.orgA);
  const quote = await seedQuote(world.orgA, world.own, "Q/1/2027", {
    quote: {
      companyId: buyer.kind === "person" ? null : world.own.northwind,
      personId: buyer.kind === "person" ? personId : null,
      ownerId: world.marek.id,
      currency,
    },
    version: { status, sentAt: SAVED_AT, buyer, ...sums },
    items: items.map(({ net, taxPercent }) =>
      savedItem(world, null, { net, unitPrice: net, taxPercent }),
    ),
  });
  const token = await linkFor(world.orgA, quote.versionId);
  return { ...quote, personId, token };
}
