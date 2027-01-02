import {
  afterAll,
  afterEach,
  beforeAll,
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

import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { consentText } from "../services/consent-text";
import { ENGLISH_CONSENT, POLISH_CONSENT } from "./answer-fixture";
import {
  changeQuoteSettings,
  createApprovalWorld,
  seedQuoteSettings,
  type ApprovalWorld,
} from "./approval-fixture";
import { forgetQuoteTraces, NOW, recordQuoteTraces } from "./quotes-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function ask(locale: "en" | "pl", organizationId = world.orgA) {
  return runInRequestOrganization({ organizationId }, () =>
    consentText(
      prisma,
      { organizationId },
      { locale, buyer: { kind: "company" } },
    ),
  );
}

describe("the text next to the acceptance for a company", () => {
  it("is the standard one in the asked language without an own one", async () => {
    expect(await ask("en")).toBe(ENGLISH_CONSENT);
    expect(await ask("pl")).toBe(POLISH_CONSENT);
  });

  it("is the standard one for an organization without settings", async () => {
    expect(await ask("en", world.orgB)).toBe(ENGLISH_CONSENT);
  });

  it("is the own one only in the language in which it was written", async () => {
    await changeQuoteSettings(world.orgA, {
      consentText: { pl: "Zgadzam się.\nOgólne warunki." },
    });

    expect(await ask("pl")).toBe("Zgadzam się.\nOgólne warunki.");
    expect(await ask("en")).toBe(ENGLISH_CONSENT);
  });

  it("is the standard one when the own one is empty", async () => {
    await changeQuoteSettings(world.orgA, {
      consentText: { en: "", pl: null },
    });

    expect(await ask("en")).toBe(ENGLISH_CONSENT);
    expect(await ask("pl")).toBe(POLISH_CONSENT);
  });

  it("is never that of another organization", async () => {
    await seedQuoteSettings(world.orgB, {
      consentText: { en: "Terms of B" },
    });

    expect(await ask("en")).toBe(ENGLISH_CONSENT);
    expect(await ask("en", world.orgB)).toBe("Terms of B");
  });
});
