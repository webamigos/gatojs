import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
  process.env.MULTI_ORG = "true";
});

import { auth } from "@/shared/lib/auth";
import { captureMail } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";

const mailCapture = captureMail();

function signUp(signupFields: Record<string, unknown>) {
  return auth.api.signUpEmail({
    body: {
      name: "Ada",
      email: "ada@partner.example",
      password: "password-123456",
      signupFields,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a sign-up in the customized project", () => {
  it("stores the accepted terms and audits the company of the partner", async () => {
    const { user } = await signUp({
      "legal.terms": 1,
      "partners.company": "Example Works",
    });

    expect(
      await prisma.legalTermsAcceptance.findMany({
        select: { userId: true, version: true },
      }),
    ).toEqual([{ userId: user.id, version: 1 }]);
    const { organizationId } = await prisma.member.findFirstOrThrow({
      where: { userId: user.id },
      select: { organizationId: true },
    });
    expect(
      await prisma.auditLog.findMany({
        where: { organizationId, action: "partner.joined" },
        select: { entityId: true, newData: true },
      }),
    ).toEqual([{ entityId: user.id, newData: { company: "Example Works" } }]);
  });

  it("is refused without the company and creates no user", async () => {
    await expect(signUp({ "legal.terms": 1 })).rejects.toMatchObject({
      body: { fieldId: "partners.company" },
    });

    expect(await prisma.user.count()).toBe(0);
  });
});
