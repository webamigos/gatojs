import { defineSignupFields } from "@/shared/lib/modules/signup-fields";
import { legalSettings } from "./legal-settings";

const { consentVersion, signupTermsAcceptance } = legalSettings.config;

export const signupFields = defineSignupFields(
  signupTermsAcceptance
    ? [
        {
          id: "legal.terms",
          kind: "consent",
          label: "legal.signup-terms-label",
          requiredMessage: "legal.signup-terms-required",
          required: true,
          consent: { href: "/terms", version: consentVersion },
        },
      ]
    : [],
);
