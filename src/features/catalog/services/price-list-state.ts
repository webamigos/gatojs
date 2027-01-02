import type { PriceListState } from "../contracts/price.types";

interface Period {
  validFrom: string | null;
  validTo: string | null;
}

export function priceListState(
  { validFrom, validTo }: Period,
  today: string,
): PriceListState {
  if (validTo !== null && validTo < today) {
    return "ended";
  }
  return validFrom !== null && validFrom > today ? "future" : "valid";
}
