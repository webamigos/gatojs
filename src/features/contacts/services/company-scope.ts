import { defineDataScope } from "@/shared/lib/auth/data-scope";

export const companyScope = defineDataScope({
  model: "Company",
  everyRecord: "contacts.view",
  own: ({ userId }) => ({ ownerId: userId }),
});
