import { secretsIn } from "@/features/catalog/__tests__/costs-fixture";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { ApprovalWorld } from "./approval-fixture";
import { seedForCustomer } from "./customer-fixture";
import { SAVED_AT } from "./quotes-fixture";
import { changeCompany, changePerson, NORTHWIND_ADDRESS } from "./send-fixture";

const SECRET_WORD = /SECRET-[A-Z]+/g;
const REASON = /margin|no-list-price/gi;
const LIST_PRICE = /(?<!\d)8[\s,.']?642[.,]97/g;
const OTHER_VERSION = /(?<!\d)4241(?!\d)/g;
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

export async function hideSecrets(world: ApprovalWorld): Promise<void> {
  await prisma.user.updateMany({
    where: { id: { in: [world.marek.id, world.hanna.id, world.olga.id] } },
    data: { name: "SECRET-EMPLOYEE" },
  });
  await changeCompany(world.own.northwind, {
    ...NORTHWIND_ADDRESS,
    email: "SECRET-MAIL@example.com",
    phone: "SECRET-PHONE",
    website: "https://SECRET-SITE.example",
  });
  await changePerson(world.own.anna, { phone: "SECRET-NUMBER" });
}

// WHY: a hidden field of a form has "margin" in its style, which is no margin of the company.
export function withoutStyles(html: string): string {
  return html.replaceAll(/ style="[^"]*"/g, "");
}

function without(text: string, pattern: RegExp): string[] {
  return text.match(pattern) ?? [];
}

export function secretsOfCompany(text: string): string[] {
  return [
    ...secretsIn(text),
    ...without(text, SECRET_WORD),
    ...without(text, REASON),
    ...without(text, LIST_PRICE),
    ...without(text, OTHER_VERSION),
  ];
}

export function secretsOfPage(text: string): string[] {
  return [...secretsOfCompany(text), ...without(text, ID)];
}

export const SECRET_FIELDS = {
  internalNote: "SECRET-NOTE",
  approvalReasons: ["margin", "no-list-price"],
};

export async function seedSecrets(world: ApprovalWorld, status: string) {
  const author = { createdById: world.marek.id, submittedById: world.hanna.id };
  const quote = await seedForCustomer(world, {
    ...SECRET_FIELDS,
    ...author,
    status,
    sentAt: status === "approved" ? null : SAVED_AT,
  });
  const { orgA: organizationId, goods, inA } = world;
  await withoutTenantScope("test seed", async () => {
    await prisma.quoteItem.updateMany({
      where: { versionId: quote.versionId, position: 0 },
      data: {
        variantId: goods.costly,
        listPrice: "8642.97",
        priceListName: "SECRET-LIST",
      },
    });
    await prisma.quoteVersion.create({
      data: {
        ...SECRET_FIELDS,
        ...author,
        organizationId,
        quoteId: quote.id,
        quoteNumber: "Q/1/2027",
        versionNumber: 4241,
        validUntil: new Date("2027-04-30T00:00:00.000Z"),
        introduction: "SECRET-VERSION",
        net: "8642.97",
        tax: "0",
        gross: "8642.97",
        items: {
          create: [
            {
              organizationId,
              position: 0,
              name: "SECRET-ITEM",
              unitName: "pcs",
              quantityDigits: 1,
              quantity: "1",
              unitPrice: "8642.97",
              discountPercent: "0",
              net: "8642.97",
              taxRateId: inA.standard,
              taxRateName: "SECRET-RATE",
              taxPercent: "0",
            },
          ],
        },
      },
    });
    await prisma.statusChange.create({
      data: {
        organizationId,
        workflow: "quotes.version",
        recordId: quote.versionId,
        transition: "return",
        fromStatus: "pending_approval",
        toStatus: "draft",
        reason: "SECRET-REASON",
        actorUserId: world.hanna.id,
      },
    });
    if (status === "accepted" || status === "rejected") {
      await prisma.quoteAnswer.create({
        data: {
          organizationId,
          quoteId: quote.id,
          versionId: quote.versionId,
          answer: status,
          firstName: "SECRET-FIRST",
          lastName: "SECRET-LAST",
          email: "SECRET-ANSWER@example.com",
          consentText: "SECRET-CONSENT",
          comment: "SECRET-COMMENT",
          answeredAt: SAVED_AT,
          channel: "recorded",
          recordedById: world.marek.id,
        },
      });
    }
  });
  return quote;
}
