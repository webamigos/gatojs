export const BUYER_KINDS = ["company", "person"] as const;

export type BuyerKind = (typeof BUYER_KINDS)[number];
