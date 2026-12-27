import { defineSignupFields } from "@/shared/lib/modules/signup-fields";

export const signupFields = defineSignupFields([
  {
    id: "partners.company",
    kind: "text",
    label: "partners.company-label",
    required: true,
  },
]);
