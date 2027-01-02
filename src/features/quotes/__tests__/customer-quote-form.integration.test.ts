import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { wholeText } from "@/features/catalog/__tests__/costs-fixture";
import { prisma } from "@/shared/lib/prisma";
import {
  changeQuoteSettings,
  createApprovalWorld,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  htmlOf,
  linkFor,
  pageBehind,
  seedForCustomer,
  textOf,
} from "./customer-fixture";
import { NOW } from "./quotes-fixture";

let world: ApprovalWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the form on the page behind the link", () => {
  it.each(["accepted", "rejected", "expired", "superseded"])(
    "has no way to answer when the quote is %s",
    async (status) => {
      const { versionId } = await seedForCustomer(world, { status });

      const html = htmlOf(
        await pageBehind(await linkFor(world.orgA, versionId)),
      );

      expect(html).not.toMatch(/role="radio"|<(?:button|form|input)\b/);
      expect(textOf(html)).not.toContain("Anyone who has this link");
    },
  );

  it.each([
    [
      "en",
      "I accept this quote. I confirm that I may do it for the company.",
      "Own terms of A.",
    ],
    [
      "pl",
      "Akceptuję tę ofertę. Potwierdzam, że mogę to zrobić w imieniu firmy.",
      "Własne warunki A.",
    ],
  ] as const)(
    "gives the form the text of the acceptance in the language of the page: %s",
    async (locale, standard, own) => {
      const { versionId } = await seedForCustomer(world);
      const token = await linkFor(world.orgA, versionId);

      const textsOf = (page: string) =>
        [
          "I accept this quote. I confirm that I may do it for the company.",
          "Akceptuję tę ofertę. Potwierdzam, że mogę to zrobić w imieniu firmy.",
          "Own terms of A.",
          "Własne warunki A.",
        ].filter((text) => page.includes(text));
      expect(textsOf(wholeText(await pageBehind(token, locale)))).toEqual([
        standard,
      ]);

      await changeQuoteSettings(world.orgA, {
        consentText: { en: "Own terms of A.", pl: "Własne warunki A." },
      });
      expect(textsOf(wholeText(await pageBehind(token, locale)))).toEqual([
        own,
      ]);
    },
  );
});
