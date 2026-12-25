import { defineSignupFields } from "@/shared/lib/modules/signup-fields";
import { legalSettings } from "./legal-settings";

const { config, error } = legalSettings;
const { termsVersion, signupTermsAcceptance } = config;

export const signupFields = defineSignupFields(
  signupTermsAcceptance
    ? [
        {
          id: "legal.terms",
          kind: "consent",
          label: "legal.signup-terms-label",
          requiredMessage: "legal.signup-terms-required",
          required: true,
          consent: { href: "/terms", version: termsVersion },
          ...(error === null ? {} : { unavailable: true as const }),
        },
      ]
    : [],
);
