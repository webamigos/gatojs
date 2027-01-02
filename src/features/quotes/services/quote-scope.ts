import { defineDataScope } from "@/shared/lib/auth/data-scope";

export const quoteScope = defineDataScope({
  model: "Quote",
  everyRecord: "quotes.view",
  own: ({ userId }) => ({ ownerId: userId }),
});
