import "server-only";

import { productFactsFor } from "@/features/catalog/api";
import { companyScope, personScope } from "@/features/contacts/api";
import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { dateColumnToDay } from "@/shared/lib/timezone";
import { approvalReasonSchema } from "../../contracts/approval-reason";
import { buyerSchema } from "../../contracts/buyer.schemas";
import { newVersionRefusal } from "../../contracts/new-version";
import { statusSchema } from "../../contracts/quote-status";
import type {
  QuoteDetails,
  QuoteVersionDetails,
} from "../../contracts/quote.types";
import { itemsBefore } from "../items-before";
import { namedTotals } from "../named-rates";
import type { QuoteContext } from "../quote-client";
import { quoteScope } from "../quote-scope";

const SEES_PARTIES = "a person who sees a quote also sees for whom it is";

const ITEM = {
  id: true,
  variantId: true,
  code: true,
  name: true,
  description: true,
  unitName: true,
  quantityDigits: true,
  quantity: true,
  listPrice: true,
  priceListName: true,
  unitPrice: true,
  discountPercent: true,
  net: true,
  taxRateId: true,
  taxRateName: true,
  taxPercent: true,
} as const satisfies Prisma.QuoteItemSelect;



type VersionRow = Prisma.QuoteVersionGetPayload<{
  select: ReturnType<typeof versionSelect>;
}>;





// WHY: what was sent never changes, so only a draft asks the catalog of today.






export async function getQuoteQuery(
  id: string,
  versionNumber?: number,
): Promise<QuoteDetails | null> {
  throw new Error("not implemented");
}
