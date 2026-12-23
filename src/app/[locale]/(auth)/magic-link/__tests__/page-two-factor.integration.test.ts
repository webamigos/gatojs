import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    auth: { magicLink: true, twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("@/i18n/routing", async () => {
  const { createElement: element } = await import("react");
  return {
    Link: ({ href, children }: { href: string; children: React.ReactNode }) =>
      element("a", { href }, children),
  };
});
vi.mock("@/features/auth/components/magic-link-continue", async () => {
  const { createElement: element } = await import("react");
  return {
    MagicLinkContinue: ({ email }: { email: string }) =>
      element("button", null, `Continue as ${email}`),
  };
});
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const auth = (await import("@/features/auth/i18n/en.json")).default;
  return {
    setRequestLocale: vi.fn(),
    getLocale: vi.fn(async () => "en"),
    getTranslations: vi.fn(async () =>
      createTranslator({ locale: "en", messages: { auth }, namespace: "auth" }),
    ),
  };
});

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  createPasswordUser,
  type FactorState,
} from "@/test/integration/two-factor-user";
import MagicLinkPage from "../page";

const SECOND_FACTOR = "Sign in with your password and a code from your app.";
const ANNA_TOKEN = "fixture-token-anna";
const BASIA_TOKEN = "fixture-token-basia";
const ANNA_IDENTIFIER =
  "magic-link:vuSGIHype4y-uIV3LS3vp4V7Qhm00tLKppYjJFzoIRM";
const BASIA_IDENTIFIER =
  "magic-link:NsFXlFaka91RZ3Ao_Q9UM82R43cKiAT8vkWly863VJc";

async function storeLink(identifier: string, email: string): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier,
      value: JSON.stringify({ type: "magic-link", email }),
      expiresAt: new Date(Date.now() + 900_000),
    },
  });
}

async function createUser(email: string, factor: FactorState): Promise<void> {
  await createPasswordUser({ email, password: "Password-123", factor });
}

async function pageHtml(token: string): Promise<string> {
  const page = await MagicLinkPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve({ token }),
  });
  return renderToStaticMarkup(page);
}

beforeEach(async () => {
  await resetDatabase();
  await createUser("anna@example.com", "on");
});

afterAll(async () => {
  await resetDatabase();
  await prisma.$disconnect();
});

describe("magic link landing page on the database", () => {
  it.each(["anna@example.com", "Anna@Example.COM"])(
    "sends %s with the factor on to the password",
    async (email) => {
      await createUser("basia@example.com", "none");
      await storeLink(ANNA_IDENTIFIER, email);

      const html = await pageHtml(ANNA_TOKEN);

      expect(html).toContain(SECOND_FACTOR);
      expect(html).not.toContain("Continue as");
    },
  );

  it.each(["none", "unconfirmed"] as const)(
    "lets basia with the factor %s continue while anna has it on",
    async (factor) => {
      await createUser("basia@example.com", factor);
      await storeLink(ANNA_IDENTIFIER, "anna@example.com");
      await storeLink(BASIA_IDENTIFIER, "basia@example.com");

      const html = await pageHtml(BASIA_TOKEN);

      expect(html).toContain("Continue as basia@example.com");
      expect(html).not.toContain(SECOND_FACTOR);
    },
  );

  it("does not use the link up", async () => {
    await storeLink(ANNA_IDENTIFIER, "anna@example.com");

    await pageHtml(ANNA_TOKEN);

    expect(
      await prisma.verification.count({
        where: { identifier: ANNA_IDENTIFIER },
      }),
    ).toBe(1);
  });
});
