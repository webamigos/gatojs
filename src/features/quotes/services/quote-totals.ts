import {
  addDecimals,
  compareDecimals,
  currencyUnits,
  multiplyDecimals,
  percentOf,
  roundDecimal,
  subtractDecimals,
} from "@/shared/lib/numbers";
import type { QuoteSums, RateTotal } from "../contracts/quote.types";
import { refusal } from "./quote-client";

export const CALCULATION = 1;
const LARGEST_AMOUNT = "999999999999.99";

export interface CountedItem {
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRateId: string;
  taxPercent: string;
}

export interface QuoteTotals extends QuoteSums {
  items: string[];
  rates: RateTotal[];
}

function currencyDigits(currency: string): number {
  return currencyUnits(currency, "en").fractionDigits;
}

function itemNet(
  { quantity, unitPrice, discountPercent }: CountedItem,
  digits: number,
): string {
  const paidPercent = subtractDecimals("100", discountPercent);
  return roundDecimal(
    percentOf(multiplyDecimals(quantity, unitPrice), paidPercent),
    digits,
  );
}

// WHY: only shown next to an item. The total is never the sum of these amounts.
export function grossOfItem(
  { net, taxPercent }: { net: string; taxPercent: string },
  currency: string,
): string {
  const tax = roundDecimal(
    percentOf(net, taxPercent),
    currencyDigits(currency),
  );
  return addDecimals(net, tax);
}

// WHY: a rate is its id and not its percent, and its tax is rounded once from the sum. Rounding
// the tax of each item would give another amount on a long quote.
function rateTotals(
  items: readonly CountedItem[],
  nets: readonly string[],
  digits: number,
): RateTotal[] {
  const rates = new Map(
    items.map(({ taxRateId, taxPercent }) => [taxRateId, taxPercent]),
  );
  return [...rates].map(([taxRateId, percent]) => {
    const net = addDecimals(
      ...nets.filter((_net, index) => items[index].taxRateId === taxRateId),
    );
    return {
      taxRateId,
      net,
      tax: roundDecimal(percentOf(net, percent), digits),
    };
  });
}

export function quoteTotals(
  items: readonly CountedItem[],
  digits: number,
): QuoteTotals {
  const nets = items.map((item) => itemNet(item, digits));
  const rates = rateTotals(items, nets, digits);
  const net = addDecimals(...nets);
  const tax = addDecimals(...rates.map((rate) => rate.tax));
  return { items: nets, rates, net, tax, gross: addDecimals(net, tax) };
}

function assertAmountsFit({ items, net, tax, gross }: QuoteTotals): void {
  const isTooLarge = [...items, net, tax, gross].some(
    (amount) => compareDecimals(amount, LARGEST_AMOUNT) > 0,
  );
  if (isTooLarge) {
    throw refusal("quotes.amount-too-large");
  }
}

export function countItems(
  items: readonly CountedItem[],
  currency: string,
): QuoteTotals {
  const totals = quoteTotals(items, currencyDigits(currency));
  assertAmountsFit(totals);
  return totals;
}
