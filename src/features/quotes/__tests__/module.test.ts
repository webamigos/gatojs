import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { quoteArchive } from "../archives";
import { events } from "../events";
import quotesModule from "../module";
import { quoteNumbering } from "../numberings";
import { shareTargets } from "../share-targets";
import { slots } from "../slots";

type Messages = Record<string, string | Record<string, string>>;

function readMessages(locale: string): Messages {
  return JSON.parse(
    readFileSync(path.join(__dirname, "..", "i18n", `${locale}.json`), "utf8"),
  ) as Messages;
}

function textsOf(messages: Messages): [string, string][] {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[key, value] as [string, string]]
      : textsOf(value).map(([inner, text]): [string, string] => [
          `${key}.${inner}`,
          text,
        ]),
  );
}

describe("the quotes module", () => {
  it("is registered once and uses five modules", () => {
    expect(modules.filter(({ key }) => key === "quotes")).toHaveLength(1);
    expect(quotesModule.requires).toEqual([
      "contacts",
      "catalog",
      "numbering",
      "workflows",
      "share-links",
    ]);
  });

  it("is open to every role, and its link needs the right to see quotes", () => {
    expect(quotesModule).toMatchObject({
      key: "quotes",
      roles: ["owner", "admin", "member"],
      routePrefixes: ["/quotes"],
      nav: [
        {
          id: "quotes.quotes",
          href: "/quotes",
          labelKey: "nav-quotes",
          permission: "quotes.view",
        },
      ],
    });
  });

  it("lets a member write and send quotes, and not approve them or change the settings", () => {
    expect(quotesModule.permissions).toEqual({
      "quotes.view": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-view",
      },
      "quotes.edit": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-edit",
      },
      "quotes.send": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-send",
      },
      "quotes.approve": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-approve",
      },
      "quotes.manage": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-manage",
      },
    });
  });

  it("declares its commands, events and entries of the log", () => {
    expect(quotesModule.commands).toEqual([
      "quotes.create-quote",
      "quotes.create-version",
      "quotes.update-draft",
      "quotes.change-status",
      "quotes.send",
      "quotes.create-link",
      "quotes.close-links",
      "quotes.record-answer",
      "quotes.archive-quote",
      "quotes.restore-quote",
      "quotes.update-settings",
    ]);
    expect(quotesModule.auditActions?.map(({ action }) => action)).toEqual([
      "quotes.created",
      "quotes.version-created",
      "quotes.draft-updated",
      "quotes.settings-changed",
    ]);
    expect(
      extensionPoints.events
        .map(({ key }) => key)
        .filter((key) => key.startsWith("quotes."))
        .toSorted(),
    ).toEqual([
      "quotes.accepted",
      "quotes.archived",
      "quotes.created",
      "quotes.draft-updated",
      "quotes.expired",
      "quotes.rejected",
      "quotes.restored",
      "quotes.sent",
      "quotes.settings-changed",
      "quotes.status-changed",
      "quotes.version-created",
    ]);
  });

  it("numbers quotes from 1 in every year and archives them", () => {
    expect(quoteNumbering).toMatchObject({
      key: "quotes.quote",
      model: "Quote",
      field: "number",
    });
    expect(quoteArchive).toMatchObject({ key: "quotes.quote", model: "Quote" });
  });
});

describe("the quotes in other modules", () => {
  it("offer one thing that can be made for a customer of contacts", () => {
    expect(slots).toEqual([
      {
        slot: "contacts.customer.actions",
        id: "quotes.make-quote",
        priority: 50,
        component: expect.any(Function),
      },
    ]);
  });
});

describe("a link to a quote", () => {
  it("needs the right to send quotes and leads to the page of the customer", () => {
    expect(shareTargets).toHaveLength(1);
    const [target] = shareTargets;
    expect(target).toMatchObject({
      key: "quotes.version",
      label: { en: "Quote", pl: "Oferta" },
      permission: "quotes.send",
    });
    expect(target?.path("abc")).toBe("/shared/quotes/abc");
  });
});

describe("the events of quotes", () => {
  const secrets = {
    companyName: "Northwind",
    personName: "Anna Nowak",
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@northwind.example",
    comment: "SECRET-COMMENT",
    consentText: "SECRET-CONSENT",
    net: "100",
    gross: "123",
    unitPrice: "100",
    internalNote: "SECRET-NOTE",
    maxDiscountPercent: "10",
    reason: "SECRET-REASON",
    cost: "50",
    url: "https://app.example.com/shared/quotes/SECRET-TOKEN",
    buyer: { name: "Northwind" },
    marginPercent: "19.39",
  };
  const version = {
    quoteId: "quote-1",
    number: "Q/1/2027",
    versionId: "version-1",
    versionNumber: 1,
  };

  it.each([
    ["quotes.created", version],
    ["quotes.draft-updated", version],
    ["quotes.sent", version],
    ["quotes.rejected", version],
    ["quotes.version-created", version],
    ["quotes.expired", version],
    [
      "quotes.status-changed",
      {
        workflow: "quotes.version",
        recordId: "version-1",
        statusChangeId: "change-1",
        transition: "return",
        from: "pending_approval",
        to: "draft",
        quoteId: "quote-1",
        number: "Q/1/2027",
        versionNumber: 1,
      },
    ],
    ["quotes.archived", { recordId: "quote-1" }],
    ["quotes.restored", { recordId: "quote-1" }],
    ["quotes.settings-changed", { changedFields: ["approvalsOn"] }],
  ] as const)("%s carries no name, amount or note", (name, payload) => {
    expect(events[name].parse({ ...secrets, ...payload })).toEqual(payload);
  });

  it("quotes.accepted carries the sums and the currency, and no name or comment", () => {
    const payload = { ...version, net: "275", gross: "331", currency: "PLN" };

    expect(events["quotes.accepted"].parse({ ...secrets, ...payload })).toEqual(
      payload,
    );
  });
});

describe("the texts of quotes", () => {
  it("have the same keys in en and pl, and none is empty", () => {
    const english = textsOf(readMessages("en"));
    const polish = textsOf(readMessages("pl"));

    expect(polish.map(([key]) => key)).toEqual(english.map(([key]) => key));
    expect(
      [...english, ...polish].filter(([, text]) => text.trim() === ""),
    ).toEqual([]);
  });

  it.each([
    [
      "en",
      {
        "quotes-empty": "No quotes yet. Make the first one.",
        "item-no-list-price": "The product has no price on any list.",
        "customer-accepted-on": "This quote was accepted on {date}.",
        "customer-outdated": "This quote is outdated. Ask for the new version.",
        "customer-expired":
          "This quote was valid until {date}. Ask for a new one.",
        "customer-rejected": "You rejected this quote.",
        "answer-anyone": "Anyone who has this link can accept the quote.",
        "answer-consent":
          "I accept this quote. I confirm that I may do it for the company.",
        errors: {
          "not-a-draft": "This version can no longer be changed",
          "amount-too-large":
            "The amount is too large. Check the price and the quantity",
          "approval-needed": "This quote needs an approval",
          "approval-not-needed": "This quote does not need an approval",
          "own-approval": "You cannot approve your own quote",
          "not-author": "Only the author of the quote can do this",
          "prices-changed":
            "Prices have changed since you saved. Check the amounts",
          "validity-ended":
            "The last valid day has passed. Change the day first",
          "not-sent": "This version was not sent",
          "already-accepted": "The customer has already accepted this quote",
          "already-rejected": "This quote was already rejected",
          outdated: "This quote is outdated. Ask for the new version",
          expired: "The quote is no longer valid. Ask for a new one",
          "version-in-work": "This quote already has a version in work",
        },
      },
    ],
    [
      "pl",
      {
        "quotes-empty": "Nie ma jeszcze ofert. Przygotuj pierwszą.",
        "item-no-list-price": "Produkt nie ma ceny w żadnym cenniku.",
        "customer-accepted-on": "Oferta została zaakceptowana {date}.",
        "customer-outdated":
          "Ta oferta jest nieaktualna. Poproś o nową wersję.",
        "customer-expired": "Oferta była ważna do {date}. Poproś o nową.",
        "customer-rejected": "Oferta została odrzucona.",
        "answer-anyone": "Ofertę może zaakceptować każdy, kto ma ten link.",
        "answer-consent":
          "Akceptuję tę ofertę. Potwierdzam, że mogę to zrobić w imieniu firmy.",
        errors: {
          "not-a-draft": "Tej wersji nie można już zmienić",
          "amount-too-large": "Kwota jest za duża. Sprawdź cenę i ilość",
          "approval-needed": "Ta oferta wymaga akceptacji",
          "approval-not-needed": "Ta oferta nie wymaga akceptacji",
          "own-approval": "Nie możesz zaakceptować własnej oferty",
          "not-author": "Może to zrobić tylko autor oferty",
          "prices-changed":
            "Ceny zmieniły się od ostatniego zapisu. Sprawdź kwoty",
          "already-accepted": "Klient zaakceptował już tę ofertę",
          "already-rejected": "Ta oferta została już odrzucona",
          outdated: "Ta oferta jest nieaktualna. Poproś o nową wersję",
          expired: "Termin ważności oferty minął. Poproś o nową",
          "version-in-work": "Ta oferta ma już wersję w przygotowaniu",
        },
      },
    ],
  ])("are those of the spec in %s", (locale, texts) => {
    expect(readMessages(locale)).toMatchObject(texts);
  });
});
