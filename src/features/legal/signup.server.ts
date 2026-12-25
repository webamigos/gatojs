import { defineSignupHandler } from "@/shared/lib/auth/signup-handlers";
import { prisma } from "@/shared/lib/prisma";
import { LegalTermsOutdatedError } from "./legal-config";
import { legalSettings } from "./legal-settings";

export const signupHandler = defineSignupHandler(async (input) => {
  const { config, error } = legalSettings;
  if (error !== null && config.signupTermsAcceptance) {
    throw error;
  }
  const version = input.values["legal.terms"];
  if (typeof version !== "number") {
    return;
  }
  if (version !== config.termsVersion) {
    throw new LegalTermsOutdatedError(version, config.termsVersion);
  }
  const method =
    input.method.kind === "social"
      ? `social:${input.method.providerId}`
      : "password";
  await prisma.legalTermsAcceptance.upsert({
    where: { userId_version: { userId: input.userId, version } },
    create: { userId: input.userId, version, method },
    update: {},
  });
});
