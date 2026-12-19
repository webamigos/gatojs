import { defineSignupHandler } from "@/shared/lib/auth/signup-handlers";
import { prisma } from "@/shared/lib/prisma";

export const signupHandler = defineSignupHandler(async (input) => {
  const version = input.values["legal.terms"];
  if (typeof version !== "number") {
    return;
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
