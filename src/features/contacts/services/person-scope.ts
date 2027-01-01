import { defineDataScope } from "@/shared/lib/auth/data-scope";

export const personScope = defineDataScope({
  model: "Person",
  everyRecord: "contacts.view",
  own: ({ userId }) => ({
    companies: { some: { company: { ownerId: userId } } },
  }),
});
