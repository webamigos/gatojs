import {
  compareDecimals,
  multiplyDecimals,
  subtractDecimals,
} from "@/shared/lib/numbers";
import type { MarginRequest, MarginVerdict } from "../contracts/cost.types";
import type { CatalogClient, CatalogContext } from "./catalog-client";
import { costsForVerdicts } from "./costs";
import { readSettings } from "./settings";

const NEVER_BELOW_THE_COST = "0";

interface MarginFacts {
  net: string;
  quantity: string;
  cost: string;
  minimum: string;
}

// WHY: compared without a division, so nothing is rounded. With net 0 both sides are 0 for any
// minimum, and giving something away is then right only without a cost and a minimum.
export function marginVerdict({
  net,
  quantity,
  cost,
  minimum,
}: MarginFacts): MarginVerdict {
  const left = subtractDecimals(net, multiplyDecimals(cost, quantity));
  const isFree = compareDecimals(net, "0") === 0;
  const isEnough =
    compareDecimals(
      multiplyDecimals(left, "100"),
      multiplyDecimals(minimum, isFree ? "1" : net),
    ) >= 0;
  return isEnough ? "ok" : "below-minimum";
}

export async function marginVerdicts(
  db: CatalogClient,
  context: CatalogContext,
  { currency, lines }: MarginRequest,
): Promise<MarginVerdict[]> {
  const settings = await readSettings(db, context);
  const costs = await costsForVerdicts(
    db,
    context,
    lines.flatMap(({ variantId }) => variantId ?? []),
  );
  return lines.map(({ variantId, net, quantity }) => {
    const found = variantId === null ? undefined : costs.get(variantId);
    if (found === undefined || settings.currency !== currency) {
      return "unknown";
    }
    return marginVerdict({
      net,
      quantity,
      cost: found.cost,
      minimum:
        found.minMarginPercent ??
        settings.defaultMinMarginPercent ??
        NEVER_BELOW_THE_COST,
    });
  });
}
