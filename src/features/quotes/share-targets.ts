import { defineShareTarget } from "@/features/share-links/api";
import { QUOTE_TARGET } from "./contracts/shared-quote";

export const shareTargets = [
  defineShareTarget({
    key: QUOTE_TARGET,
    label: { en: "Quote", pl: "Oferta" },
    permission: "quotes.send",
    path: (token) => `/shared/quotes/${token}`,
  }),
];
