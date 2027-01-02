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

import { wholeText } from "@/features/catalog/__tests__/costs-fixture";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { consentText } from "../services/consent-text";
import {
  accept,
  ENGLISH_CONSENT,
  POLISH_CONSENT,
  reject,
  savedOn,
  storedAnswers,
} from "./answer-fixture";
import {
  changeQuoteSettings,
  createApprovalWorld,
  expectNothingMoves,
  seedQuoteSettings,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import { pageBehind } from "./customer-fixture";
import {
  audits,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOW,
  received,
  recordQuoteTraces,
  sentEvents,
} from "./quotes-fixture";
import {
  HOME_BUYER,
  PERSONAL_DATA,
  PRIVATE_ENGLISH,
  PRIVATE_POLISH,
  seedPrivateSent,
} from "./private-sending-fixture";
import { NORTHWIND_BUYER } from "./send-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function ask(
  kind: "company" | "person",
  locale: "en" | "pl",
  organizationId = world.orgA,
) {
  return runInRequestOrganization({ organizationId }, () =>
    consentText(prisma, { organizationId }, { locale, buyer: { kind } }),
  );
}

const { kind: _kind, ...COPY_WITHOUT_KIND } = NORTHWIND_BUYER;

describe("the text next to the acceptance", () => {
  it.each([
    ["person", "en", "I accept this quote."],
    ["person", "pl", "Akceptuję tę ofertę."],
    ["company", "en", ENGLISH_CONSENT],
    ["company", "pl", POLISH_CONSENT],
  ] as const)("without an own one, for a %s in %s is: %s", async (...row) => {
    const [kind, locale, text] = row;

    expect(await ask(kind, locale)).toBe(text);
    expect(await ask(kind, locale, world.orgB)).toBe(text);
  });

  it("is the own one for everybody, only in its language", async () => {
    await changeQuoteSettings(world.orgA, {
      consentText: { pl: "Własne warunki A." },
    });

    expect(await ask("person", "pl")).toBe("Własne warunki A.");
    expect(await ask("company", "pl")).toBe("Własne warunki A.");
    expect(await ask("person", "en")).toBe(PRIVATE_ENGLISH);
  });

  it("is the standard one for a private person when the own one is empty", async () => {
    await changeQuoteSettings(world.orgA, {
      consentText: { en: "", pl: null },
    });

    expect(await ask("person", "en")).toBe(PRIVATE_ENGLISH);
    expect(await ask("person", "pl")).toBe(PRIVATE_POLISH);
  });

  it("for a private person is never that of another organization", async () => {
    await seedQuoteSettings(world.orgB, { consentText: { en: "Terms of B" } });

    expect(await ask("person", "en")).toBe(PRIVATE_ENGLISH);
  });
});

describe("the text on the page behind the link", () => {
  it.each([
    ["en", "I accept this quote.", "for the company"],
    ["pl", "Akceptuję tę ofertę.", "w imieniu firmy"],
  ] as const)(
    "for a private person says nothing about a company: %s",
    async (locale, text, company) => {
      const { token } = await seedPrivateSent(world);

      const page = wholeText(await pageBehind(token, locale));

      expect(page).toContain(text);
      expect(page).not.toContain(company);
    },
  );

  it("is the own one of the organization also for a private person", async () => {
    await changeQuoteSettings(world.orgA, {
      consentText: { en: "Own terms of A." },
    });
    const { token } = await seedPrivateSent(world);

    const page = wholeText(await pageBehind(token));

    expect(page).toContain("Own terms of A.");
    expect(page).not.toContain("I accept this quote.");
  });

  it("is the one of a company for a copy saved without a kind", async () => {
    const { token } = await seedPrivateSent(world, {
      buyer: COPY_WITHOUT_KIND,
    });

    expect(wholeText(await pageBehind(token))).toContain(ENGLISH_CONSENT);
  });
});

describe("a quote answered by a private person", () => {
  it.each([
    ["en", "I accept this quote."],
    ["pl", "Akceptuję tę ofertę."],
  ])("is accepted with the text that was shown: %s", async (locale, text) => {
    const quote = await seedPrivateSent(world);

    expect(await accept(quote, { locale })).toEqual(savedOn("2027-03-01"));

    expect(await storedAnswers(quote.id)).toMatchObject([
      {
        organizationId: world.orgA,
        versionId: quote.versionId,
        answer: "accepted",
        firstName: "Ewa",
        lastName: "Adamska",
        email: "ewa@northwind.example",
        consentText: text,
        channel: "link",
      },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "accepted",
      buyer: HOME_BUYER,
    });
  });

  it("is accepted with the own text of the organization", async () => {
    await changeQuoteSettings(world.orgA, {
      consentText: { en: "Own terms of A." },
    });
    const quote = await seedPrivateSent(world);

    await accept(quote);

    expect(await storedAnswers(quote.id)).toMatchObject([
      { consentText: "Own terms of A." },
    ]);
  });

  it("keeps the text of a company for a copy saved without a kind", async () => {
    const quote = await seedPrivateSent(world, { buyer: COPY_WITHOUT_KIND });

    await accept(quote);

    expect(await storedAnswers(quote.id)).toMatchObject([
      { consentText: ENGLISH_CONSENT },
    ]);
  });

  it("is announced with the saved total and without the person", async () => {
    const quote = await seedPrivateSent(world);

    await accept(quote);

    expect(sentEvents()).toContainEqual({
      name: "quotes.accepted",
      payload: {
        quoteId: quote.id,
        number: "Q/1/2027",
        versionId: quote.versionId,
        versionNumber: 1,
        net: "0.66",
        gross: "0.81",
        currency: "PLN",
      },
    });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify([received, audits])).not.toMatch(PERSONAL_DATA);
  });

  it("is rejected without a text", async () => {
    const quote = await seedPrivateSent(world);

    expect(await reject(quote)).toEqual(savedOn("2027-03-01"));

    expect(await storedAnswers(quote.id)).toMatchObject([
      { answer: "rejected", consentText: null, comment: "Too expensive" },
    ]);
  });

  it("is not accepted without the consent", async () => {
    const quote = await seedPrivateSent(world);

    await expectNothingMoves(
      () => accept(quote, { consent: false }),
      INVALID_INPUT,
    );
  });

  it("keeps the first answer and its text when it is given again in another language", async () => {
    const quote = await seedPrivateSent(world);
    await accept(quote);
    forgetQuoteTraces();

    await expectNothingMoves(
      () => accept(quote, { locale: "pl" }),
      savedOn("2027-03-01"),
    );
    expect(await storedAnswers(quote.id)).toMatchObject([
      { consentText: PRIVATE_ENGLISH },
    ]);
  });
});
