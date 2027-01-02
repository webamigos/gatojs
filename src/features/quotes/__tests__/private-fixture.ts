import { expect } from "vitest";
import { ERASED } from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { ApprovalWorld, SeededQuote } from "./approval-fixture";
import { withinTheLimit } from "./approval-fixture";
import {
  audits,
  received,
  SAVED_AT,
  seedGroup,
  seedPriceList,
  seedQuote,
  storedQuotes,
  type Records,
} from "./quotes-fixture";
import { changePerson } from "./send-fixture";

export { PERSON_ERASED } from "@/features/contacts/__tests__/contacts-fixture";

export const BUYER_MISSING = {
  success: false,
  code: "quotes.buyer-missing",
  error: "Choose the customer of this quote",
};

export const ANNA_BUYER = {
  kind: "person",
  name: "Anna Nowak",
  identifierValue: null,
  street: null,
  postalCode: null,
  city: null,
  country: null,
  person: null,
};

export const ANY_NAME = /Anna|Nowak|Ewa|Adamska/i;

type Seed = NonNullable<Parameters<typeof seedQuote>[3]>;

export function seedPrivate(
  organizationId: string,
  records: Records,
  number: string,
  { quote, ...seed }: Seed = {},
): Promise<SeededQuote> {
  return seedQuote(organizationId, records, number, {
    ...seed,
    quote: { companyId: null, personId: records.anna, ...quote },
  });
}

export function seedPrivateSent(
  world: ApprovalWorld,
  number = "Q/1/2027",
  fields: Seed["version"] = {},
): Promise<SeededQuote> {
  const { version, items } = withinTheLimit(world);
  return seedPrivate(world.orgA, world.own, number, {
    quote: { ownerId: world.marek.id },
    version: {
      ...version,
      createdById: world.marek.id,
      status: "sent",
      sentAt: SAVED_AT,
      buyer: ANNA_BUYER,
      ...fields,
    },
    items,
  });
}

export function archivePerson(id: string): Promise<void> {
  return changePerson(id, { archivedAt: SAVED_AT });
}

export function removePersonalData(id: string): Promise<void> {
  return changePerson(id, ERASED);
}

export async function seedWholesale(
  organizationId: string,
  companyId: string,
  variantId: string,
): Promise<void> {
  const groupId = await seedGroup(organizationId, "Wholesale", "wholesale");
  await withoutTenantScope("test seed", () =>
    prisma.company.updateMany({ where: { id: companyId }, data: { groupId } }),
  );
  await seedPriceList(organizationId, "Wholesale", {
    forEveryone: false,
    groupIds: [groupId],
    prices: [[variantId, "0", "80"]],
  });
}

export async function expectNothingWritten(
  attempt: () => Promise<unknown>,
  refusal: object,
): Promise<void> {
  const before = await storedQuotes();
  expect(await attempt()).toEqual(refusal);
  expect(await storedQuotes()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}
