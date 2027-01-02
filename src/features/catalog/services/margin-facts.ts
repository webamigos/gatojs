import type { PersonContext } from "@/shared/lib/auth/data-scope";
import {
  compareDecimals,
  divideDecimals,
  multiplyDecimals,
  subtractDecimals,
} from "@/shared/lib/numbers";
import type { MarginFacts, MarginRequest } from "../contracts/cost.types";
import type { CatalogClient } from "./catalog-client";
import { assertSeesCosts } from "./costs";
import { marginLines } from "./margin-verdicts";

const PERCENT_DIGITS = 2;

function marginPercent(net: string, costs: string): string | null {
  return compareDecimals(net, "0") === 0
    ? null
    : divideDecimals(
        multiplyDecimals(subtractDecimals(net, costs), "100"),
        net,
        PERCENT_DIGITS,
      );
}

export async function marginFacts(
  db: CatalogClient,
  context: PersonContext,
  request: MarginRequest,
): Promise<(MarginFacts | null)[]> {
  assertSeesCosts(context);
  const lines = await marginLines(db, context, request);
  return lines.map(
    (line) =>
      line && {
        cost: line.cost,
        marginPercent: marginPercent(
          line.net,
          multiplyDecimals(line.cost, line.quantity),
        ),
        minMarginPercent: line.minimum,
      },
  );
}
