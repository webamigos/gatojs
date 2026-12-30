import { defineDataScope } from "@/shared/lib/auth/data-scope";

export const uploadScope = defineDataScope({
  model: "Upload",
  everyRecord: "uploads.view-all",
  own: ({ userId }) => ({ uploadedById: userId }),
});
