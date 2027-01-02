import { requireCompany } from "@/features/contacts/api";
import type { PersonContext } from "@/shared/lib/auth/data-scope";
import { isId } from "@/shared/lib/ids";
import { dayToDateColumn } from "@/shared/lib/timezone";
import type { FoundPrice, PriceRequest } from "../contracts/price.types";
import type { CatalogClient } from "./catalog-client";
import { compareLists, reachedStep } from "./price-choice";
import { assertQuantity } from "./quantity";

async function groupOf(
  db: CatalogClient,
  context: PersonContext,
  {
    companyId,
    mayCompanyBeArchived: mayBeArchived,
  }: Pick<PriceRequest, "companyId" | "mayCompanyBeArchived">,
): Promise<string | null> {
  return companyId === null
    ? null
    : (await requireCompany(db, context, companyId, { mayBeArchived })).groupId;
}

function listsFor(
  { organizationId }: Pick<PersonContext, "organizationId">,
  { currency, day }: Pick<PriceRequest, "currency" | "day">,
  groupId: string | null,
) {
  const date = dayToDateColumn(day);
  return {
    organizationId,
    archivedAt: null,
    currency,
    AND: [
      { OR: [{ validFrom: null }, { validFrom: { lte: date } }] },
      { OR: [{ validTo: null }, { validTo: { gte: date } }] },
      {
        OR: [
          { forEveryone: true },
          ...(groupId === null
            ? []
            : [{ groups: { some: { organizationId, groupId } } }]),
        ],
      },
    ],
  };
}

async function variantsWithPrices(
  db: CatalogClient,
  context: PersonContext,
  request: PriceRequest,
) {
  const groupId = await groupOf(db, context, request);
  const { organizationId } = context;
  const variants = await db.productVariant.findMany({
    where: {
      organizationId,
      id: { in: request.lines.map(({ variantId }) => variantId).filter(isId) },
      archivedAt: null,
      product: { archivedAt: null },
    },
    select: {
      id: true,
      product: { select: { unit: { select: { quantityDigits: true } } } },
      prices: {
        where: {
          organizationId,
          priceList: listsFor(context, request, groupId),
        },
        select: {
          minQuantity: true,
          unitPrice: true,
          priceList: {
            select: {
              id: true,
              name: true,
              validFrom: true,
              createdAt: true,
              groups: { where: { organizationId }, select: { groupId: true } },
            },
          },
        },
      },
    },
  });
  return new Map(
    variants.map(({ id, product, prices }) => [
      id,
      {
        quantityDigits: product.unit.quantityDigits,
        prices: prices.map(({ minQuantity, unitPrice, priceList }) => ({
          minQuantity: minQuantity.toFixed(),
          unitPrice: unitPrice.toFixed(),
          priceList: {
            ...priceList,
            isForGroup: priceList.groups.some(
              (group) => group.groupId === groupId,
            ),
          },
        })),
      },
    ]),
  );
}

type PricesOfVariant =
  Awaited<ReturnType<typeof variantsWithPrices>> extends Map<string, infer V>
    ? V
    : never;

function choosePrice(
  { prices }: PricesOfVariant,
  quantity: string,
): FoundPrice {
  const reached = prices.filter(
    (price) => reachedStep([price], quantity) !== null,
  );
  const [first] = reached
    .map(({ priceList }) => priceList)
    .toSorted(compareLists);
  const step = reachedStep(
    reached.filter(({ priceList }) => priceList.id === first?.id),
    quantity,
  );
  return step === null
    ? { status: "no-price" }
    : {
        status: "priced",
        unitPrice: step.unitPrice,
        priceListId: step.priceList.id,
        priceListName: step.priceList.name,
      };
}

export async function priceFor(
  db: CatalogClient,
  context: PersonContext,
  request: PriceRequest,
): Promise<FoundPrice[]> {
  const variants = await variantsWithPrices(db, context, request);
  return request.lines.map(({ variantId, quantity }) => {
    const variant = variants.get(variantId);
    if (variant === undefined) {
      return { status: "not-found" };
    }
    assertQuantity(quantity, variant.quantityDigits);
    return choosePrice(variant, quantity);
  });
}
