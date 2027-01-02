import { expect } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { sendQuoteCommand } from "../services/commands/send-quote-command";
import {
  seedDraft,
  versionOnPage,
  withinTheLimit,
  type ApprovalWorld,
  type SeededQuote,
} from "./approval-fixture";
import { SAVED_AT } from "./quotes-fixture";

function refused(code: string, error: string) {
  return { success: false, code, error };
}

export const VALIDITY_ENDED = refused(
  "quotes.validity-ended",
  "The last valid day has passed. Change the day first",
);
export const NOT_SENT = refused("quotes.not-sent", "This version was not sent");
export const TOO_MANY_LINKS = refused(
  "share-links.too-many",
  "This record already has 10 working links. Close one of them first",
);

export const ADDRESS =
  /^https?:\/\/[^/]+\/shared\/quotes\/([A-Za-z0-9_-]{65})$/;
export const NEW_ADDRESS = {
  success: true,
  data: { url: expect.stringMatching(ADDRESS) as string },
};

export const NORTHWIND_ADDRESS = {
  country: "PL",
  identifierType: "vat",
  identifierValue: "PL5260001246",
  street: "Prosta 1",
  postalCode: "00-001",
  city: "Warszawa",
  email: "office@northwind.example",
  phone: "555200",
  website: "https://northwind.example",
};

export const NORTHWIND_BUYER = {
  kind: "company",
  name: "Northwind",
  identifierValue: "PL5260001246",
  street: "Prosta 1",
  postalCode: "00-001",
  city: "Warszawa",
  country: "PL",
  person: { name: "Anna Nowak", email: "anna@northwind.example" },
};

type VersionFields = NonNullable<Parameters<typeof seedDraft>[2]>;

export async function changeCompany(
  id: string,
  data: Prisma.CompanyUncheckedUpdateManyInput,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.company.updateMany({
      where: { id, archivedAt: anyArchiveState },
      data,
    }),
  );
}

export async function changePerson(
  id: string,
  data: Prisma.PersonUncheckedUpdateManyInput,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.person.updateMany({
      where: { id, archivedAt: anyArchiveState },
      data,
    }),
  );
}

export async function changeQuote(
  id: string,
  data: Prisma.QuoteUncheckedUpdateManyInput,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.quote.updateMany({
      where: { id, archivedAt: anyArchiveState },
      data: { updatedAt: SAVED_AT, ...data },
    }),
  );
}

export async function seedApproved(
  world: ApprovalWorld,
  fields: VersionFields = {},
  number?: string,
): Promise<SeededQuote> {
  const quote = await seedDraft(
    world,
    withinTheLimit(world),
    { status: "approved", statusSince: SAVED_AT, ...fields },
    number,
  );
  await changeCompany(world.own.northwind, NORTHWIND_ADDRESS);
  await changeQuote(quote.id, { personId: world.own.anna });
  return quote;
}

export function seedSent(
  world: ApprovalWorld,
  fields: VersionFields = {},
  number?: string,
): Promise<SeededQuote> {
  return seedApproved(
    world,
    { status: "sent", sentAt: SAVED_AT, buyer: NORTHWIND_BUYER, ...fields },
    number,
  );
}

let lastLink = 0;

export async function seedLinkTo(
  organizationId: string,
  targetId: string,
  fields: Partial<Prisma.ShareLinkUncheckedCreateInput> = {},
): Promise<string> {
  lastLink += 1;
  const tokenHash = `seeded-${lastLink}`;
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.shareLink.create({
      data: {
        target: "quotes.version",
        targetId,
        tokenHash,
        expiresAt: new Date("2027-06-18T22:00:00.000Z"),
        createdAt: SAVED_AT,
        ...fields,
        organizationId,
      },
      select: { id: true },
    }),
  );
  return id;
}

export function linksTo(targetId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.shareLink.findMany({
      where: { targetId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  );
}

export async function send(
  { versionId }: SeededQuote,
  fields: object = {},
  confirmation?: unknown,
) {
  return sendQuoteCommand(
    { versionId, version: await versionOnPage(versionId), ...fields },
    confirmation,
  );
}

export function tokenOf(answer: { data?: { url: string } }): string {
  const token = ADDRESS.exec(answer.data?.url ?? "")?.[1];
  if (token === undefined) {
    throw new Error("The answer has no address of a quote for the customer");
  }
  return token;
}
