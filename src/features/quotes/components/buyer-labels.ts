import type { BuyerKind } from "../contracts/buyer-kind";

export const BUYER_LABELS = {
  company: "buyer-company",
  person: "buyer-private",
} as const satisfies Record<BuyerKind, string>;
