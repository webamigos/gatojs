import { defineSignupFields } from "@/shared/lib/modules/signup-fields";

export const signupFields = defineSignupFields([
  {
    id: "fixture.company",
    kind: "text",
    label: "fixture.company-label",
    required: true,
  },
  {
    id: "fixture.newsletter",
    kind: "checkbox",
    label: "fixture.newsletter-label",
    required: false,
  },
  {
    id: "fixture.terms",
    kind: "consent",
    label: "fixture.terms-label",
    required: true,
    consent: { href: "/terms", version: 2 },
  },
]);
