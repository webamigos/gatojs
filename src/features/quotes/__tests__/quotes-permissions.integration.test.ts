import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      contacts: { permissions: { "contacts.view": ["owner", "admin"] } },
      quotes: {
        permissions: {
          "quotes.view": ["owner", "admin"],
          "quotes.edit": ["owner", "admin"],
          "quotes.send": ["owner", "admin"],
        },
      },
    },
    organizationRoles: {
      reader: {
        base: "member",
        label: { en: "Reader", pl: "Czytelnik" },
        permissions: ["quotes.view"],
      },
      seller: {
        base: "member",
        label: { en: "Seller", pl: "Handlowiec" },
        permissions: ["quotes.edit", "contacts.view"],
      },
      sender: {
        base: "member",
        label: { en: "Sender", pl: "Wysyłający" },
        permissions: ["quotes.send", "contacts.view"],
      },
    },
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { archiveQuoteCommand } from "../services/commands/archive-quote-command";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { closeLinksCommand } from "../services/commands/close-links-command";
import { createLinkCommand } from "../services/commands/create-link-command";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { createVersionCommand } from "../services/commands/create-version-command";
import { recordAnswerCommand } from "../services/commands/record-answer-command";
import { restoreQuoteCommand } from "../services/commands/restore-quote-command";
import { sendQuoteCommand } from "../services/commands/send-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { findCompanyOptionQuery } from "../services/queries/find-company-option-query";
import { getAnswerQuery } from "../services/queries/get-answer-query";
import { getFormChoicesQuery } from "../services/queries/get-form-choices-query";
import { getMarginsQuery } from "../services/queries/get-margins-query";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import { getSettingsQuery } from "../services/queries/get-settings-query";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import { listQuotesQuery } from "../services/queries/list-quotes-query";
import { listSalespeopleQuery } from "../services/queries/list-salespeople-query";
import { previewTotalsQuery } from "../services/queries/preview-totals-query";
import {
  createQuotesWorld,
  DENIED,
  giveRole,
  NOT_FOUND,
  NOW,
  PAGE_NOT_FOUND,
  quoteInput,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  SAVED_VERSION,
  seedQuote,
  signInAs,
  signOut,
  storedQuotes,
  type QuotesWorld,
} from "./quotes-fixture";
import { seedLinkTo } from "./send-fixture";

let world: QuotesWorld;
let ofMarek: { id: string; versionId: string };
let ofOlga: { id: string; versionId: string };

function change(versionId: string, ownerId: string) {
  return updateDraftCommand({
    ...quoteInput(world.own, { validUntil: "2027-12-31", ownerId }),
    versionId,
    version: SAVED_VERSION,
  });
}

function submit(recordId: string) {
  return changeStatusCommand({
    recordId,
    transition: "submit",
    from: "draft",
    version: SAVED_VERSION,
  });
}

function preview() {
  const { companyId, currency, items } = quoteInput(world.own);
  return previewTotalsQuery({ companyId, currency, items });
}

const queries: [string, () => Promise<unknown>][] = [
  ["listQuotes", () => listQuotesQuery({})],
  ["getQuote", () => getQuoteQuery(ofMarek.id)],
  ["getAnswer", () => getAnswerQuery(ofMarek.id)],
  ["getMargins", () => getMarginsQuery(ofMarek.id)],
  ["getStatusChanges", () => getStatusChangesQuery(ofMarek.id)],
  ["previewTotals", preview],
  ["getFormChoices", getFormChoicesQuery],
  ["listSalespeople", listSalespeopleQuery],
  ["findCompanyOption", () => findCompanyOptionQuery(world.own.northwind)],
  ["getSettings", getSettingsQuery],
];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createQuotesWorld();
  const untaxed = {
    version: { net: "70", tax: "0", gross: "70" },
    items: [{ taxRateName: "Exempt", taxPercent: "0" }],
  };
  ofMarek = await seedQuote(world.orgA, world.own, "Q/1/2026", {
    ...untaxed,
    quote: { ownerId: world.marek.id, personId: world.own.anna },
  });
  ofOlga = await seedQuote(world.orgA, world.own, "Q/2/2026", {
    ...untaxed,
    quote: { ownerId: world.olga.id },
  });
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a member without rights to quotes", () => {
  it.each(queries)("gets no answer from %s", async (_name, ask) => {
    await expect(ask()).rejects.toMatchObject(PAGE_NOT_FOUND);
  });

  it("cannot write one", async () => {
    const before = await storedQuotes();

    expect(await createQuoteCommand(quoteInput(world.own))).toEqual(DENIED);
    expect(await change(ofMarek.versionId, world.marek.id)).toEqual(DENIED);
    expect(await submit(ofMarek.versionId)).toEqual(DENIED);
    expect(await archiveQuoteCommand({ recordId: ofMarek.id })).toEqual(DENIED);
    expect(await restoreQuoteCommand({ recordId: ofMarek.id })).toEqual(DENIED);
    expect(await storedQuotes()).toEqual(before);
  });
});

describe("a visitor without a session", () => {
  it.each(queries)("is sent to sign in by %s", async (_name, ask) => {
    signOut();

    await expect(ask()).rejects.toMatchObject(REDIRECT_TO_SIGN_IN);
  });
});

describe("a role that may only see quotes", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "reader"));

  it("sees every quote with its company and person, without the right to see contacts", async () => {
    expect(await listQuotesQuery({ search: "northwind" })).toMatchObject({
      totalItems: 2,
      items: [
        { customer: { kind: "company", name: "Northwind" } },
        { customer: { kind: "company", name: "Northwind" } },
      ],
    });
    expect(await getQuoteQuery(ofMarek.id)).toMatchObject({
      company: { name: "Northwind" },
      person: { name: "Anna Nowak" },
    });
    expect(await getQuoteQuery(ofOlga.id)).toMatchObject({
      number: "Q/2/2026",
    });
  });

  it("is offered no change of a status and sees no margin", async () => {
    expect(await getStatusChangesQuery(ofMarek.id)).toEqual([]);
    await expect(getMarginsQuery(ofMarek.id)).rejects.toMatchObject(
      PAGE_NOT_FOUND,
    );
  });

  it("cannot write one or read the settings", async () => {
    const before = await storedQuotes();

    expect(await createQuoteCommand(quoteInput(world.own))).toEqual(DENIED);
    expect(await change(ofMarek.versionId, world.marek.id)).toEqual(DENIED);
    expect(await submit(ofMarek.versionId)).toEqual(DENIED);
    expect(await archiveQuoteCommand({ recordId: ofMarek.id })).toEqual(DENIED);
    await expect(getSettingsQuery()).rejects.toMatchObject(PAGE_NOT_FOUND);
    expect(await storedQuotes()).toEqual(before);
  });
});

describe("a role that may write quotes and not see all of them", () => {
  beforeEach(() => giveRole(world.marek, world.orgA, "seller"));

  it("changes only an own quote", async () => {
    const [untouched] = (await storedQuotes()).versions.filter(
      ({ id }) => id === ofOlga.versionId,
    );

    expect(await change(ofOlga.versionId, world.olga.id)).toEqual(NOT_FOUND);
    expect(await change(ofMarek.versionId, world.marek.id)).toEqual({
      success: true,
    });
    expect(
      (await storedQuotes()).versions.filter(
        ({ id }) => id === ofOlga.versionId,
      ),
    ).toEqual([untouched]);
  });

  it("submits only an own quote", async () => {
    expect(await submit(ofOlga.versionId)).toEqual(NOT_FOUND);
    expect(await submit(ofMarek.versionId)).toMatchObject({ success: true });
    expect(
      (await storedQuotes()).versions.map(({ id, status }) => [id, status]),
    ).toEqual(
      expect.arrayContaining([
        [ofOlga.versionId, "draft"],
        [ofMarek.versionId, "pending_approval"],
      ]),
    );
  });

  it("archives and restores only an own quote", async () => {
    const archived = await seedQuote(world.orgA, world.own, "Q/3/2026", {
      quote: { ownerId: world.olga.id, archivedAt: SAVED_AT },
    });

    expect(await archiveQuoteCommand({ recordId: ofOlga.id })).toEqual(
      NOT_FOUND,
    );
    expect(await restoreQuoteCommand({ recordId: archived.id })).toEqual(
      NOT_FOUND,
    );
    expect(await archiveQuoteCommand({ recordId: ofMarek.id })).toMatchObject({
      success: true,
    });
    expect(await restoreQuoteCommand({ recordId: ofMarek.id })).toMatchObject({
      success: true,
    });
  });
});

describe("a new version", () => {
  async function seedRejected(number: string, ownerId: string) {
    const { versionId } = await seedQuote(world.orgA, world.own, number, {
      quote: { ownerId },
      version: { status: "rejected", sentAt: SAVED_AT },
    });
    return versionId;
  }

  it.each(["member", "reader", "sender"])(
    "is denied for the role %s, also of an own quote",
    async (role) => {
      await giveRole(world.marek, world.orgA, role);
      const versionId = await seedRejected("Q/8/2026", world.marek.id);
      const before = await storedQuotes();

      expect(await createVersionCommand({ versionId })).toEqual(DENIED);

      expect(await storedQuotes()).toEqual(before);
    },
  );

  it("is made only of an own quote for a role that may not see all of them", async () => {
    await giveRole(world.marek, world.orgA, "seller");
    const own = await seedRejected("Q/8/2026", world.marek.id);
    const ofOther = await seedRejected("Q/9/2026", world.olga.id);
    const before = await storedQuotes();

    expect(await createVersionCommand({ versionId: ofOther })).toEqual(
      NOT_FOUND,
    );
    expect(await storedQuotes()).toEqual(before);
    expect(await createVersionCommand({ versionId: own })).toEqual({
      success: true,
      data: { versionNumber: 2 },
    });
  });
});

describe("sending a quote, its links and its answer", () => {
  async function seedToSend(number: string, ownerId: string) {
    const approved = await seedQuote(world.orgA, world.own, `${number}/2026`, {
      quote: { ownerId },
      version: { status: "approved" },
    });
    const sent = await seedQuote(world.orgA, world.own, `${number}/2027`, {
      quote: { ownerId },
      version: { status: "sent", sentAt: SAVED_AT },
    });
    await seedLinkTo(world.orgA, sent.versionId);
    return { approved: approved.versionId, sent: sent.versionId };
  }

  function attempts({ approved, sent }: { approved: string; sent: string }) {
    return [
      () => sendQuoteCommand({ versionId: approved, version: SAVED_VERSION }),
      () => createLinkCommand({ versionId: sent }),
      () => closeLinksCommand({ versionId: sent }),
      () =>
        recordAnswerCommand({
          versionId: sent,
          answer: "accepted",
          day: "2027-03-01",
          firstName: "Anna",
          lastName: "Nowak",
          comment: null,
        }),
    ];
  }

  it.each(["member", "reader", "seller"])(
    "is denied for the role %s, also for an own quote",
    async (role) => {
      await giveRole(world.marek, world.orgA, role);
      const own = await seedToSend("Q/8", world.marek.id);
      const before = await storedQuotes();

      for (const attempt of attempts(own)) {
        expect(await attempt()).toEqual(DENIED);
      }

      expect(await storedQuotes()).toEqual(before);
    },
  );

  it("is allowed only for an own quote for a role that may not see all of them", async () => {
    await giveRole(world.marek, world.orgA, "sender");
    const own = await seedToSend("Q/8", world.marek.id);
    const ofOther = await seedToSend("Q/9", world.olga.id);
    const before = await storedQuotes();

    for (const attempt of attempts(ofOther)) {
      expect(await attempt()).toEqual(NOT_FOUND);
    }
    expect(await storedQuotes()).toEqual(before);

    for (const attempt of attempts(own)) {
      expect(await attempt()).toMatchObject({ success: true });
    }
  });
});
