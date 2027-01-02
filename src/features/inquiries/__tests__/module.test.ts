import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { events } from "../events";
import inquiriesModule from "../module";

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

function placeholdersOf(messages: Messages): [string, string[]][] {
  return textsOf(messages).map(([key, text]) => [
    key,
    (text.match(/\{[^}]*\}/g) ?? []).toSorted(),
  ]);
}

function inquiriesKeys(points: readonly { key: string }[]): string[] {
  return points
    .map(({ key }) => key)
    .filter((key) => key.startsWith("inquiries."))
    .toSorted();
}

describe("the inquiries module", () => {
  it("is registered once and requires contacts and workflows", () => {
    expect(modules.filter(({ key }) => key === "inquiries")).toHaveLength(1);
    expect(inquiriesModule.requires).toEqual(["contacts", "workflows"]);
  });

  it("shows one link to the list to everybody who may see inquiries", () => {
    expect(inquiriesModule).toMatchObject({
      key: "inquiries",
      roles: ["owner", "admin", "member"],
      routePrefixes: ["/inquiries"],
    });
    expect(inquiriesModule.nav).toEqual([
      expect.objectContaining({
        id: "inquiries.inquiries",
        href: "/inquiries",
        labelKey: "nav-inquiries",
        permission: "inquiries.view",
      }),
    ]);
  });

  it("gives inquiries to every member, and forms to an owner and an admin", () => {
    expect(inquiriesModule.permissions).toEqual({
      "inquiries.view": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-view",
      },
      "inquiries.edit": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-edit",
      },
      "inquiries.manage": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-manage",
      },
    });
  });

  it("declares eleven commands, five entries of the log and seven events", () => {
    expect(inquiriesModule.commands).toEqual([
      "inquiries.create-form",
      "inquiries.update-form",
      "inquiries.change-form-address",
      "inquiries.close-form",
      "inquiries.open-form",
      "inquiries.change-status",
      "inquiries.assign",
      "inquiries.save-note",
      "inquiries.link-contact",
      "inquiries.create-contact",
      "inquiries.update-settings",
    ]);
    expect(inquiriesModule.auditActions).toEqual([
      { action: "inquiries.form-changed", labelKey: "audit-form-changed" },
      { action: "inquiries.assigned", labelKey: "audit-assigned" },
      { action: "inquiries.note-saved", labelKey: "audit-note-saved" },
      { action: "inquiries.contact-linked", labelKey: "audit-contact-linked" },
      {
        action: "inquiries.settings-changed",
        labelKey: "audit-settings-changed",
      },
    ]);
    expect(inquiriesKeys(extensionPoints.events)).toEqual([
      "inquiries.assigned",
      "inquiries.contact-linked",
      "inquiries.form-changed",
      "inquiries.note-saved",
      "inquiries.received",
      "inquiries.settings-changed",
      "inquiries.status-changed",
    ]);
    expect(inquiriesKeys(extensionPoints.commands)).toEqual([
      "inquiries.assign",
      "inquiries.change-form-address",
      "inquiries.change-status",
      "inquiries.close-form",
      "inquiries.create-contact",
      "inquiries.create-form",
      "inquiries.link-contact",
      "inquiries.open-form",
      "inquiries.save-note",
      "inquiries.update-form",
      "inquiries.update-settings",
    ]);
  });
});

describe("the events of inquiries", () => {
  const personal = {
    email: "anna@example.com",
    name: "Anna Nowak",
    phone: "+48 600 700 800",
    company: "Northwind",
    message: "SECRET-MESSAGE",
    consentText: "SECRET-CONSENT",
    title: "Ask us",
    key: "SECRET-KEY",
  };

  it("a received inquiry carries two ids and no personal data", () => {
    const ids = { inquiryId: "inquiry-1", formId: "form-1" };

    expect(events["inquiries.received"].parse({ ...personal, ...ids })).toEqual(
      ids,
    );
  });

  it.each(["created", "updated", "address-changed", "closed", "opened"])(
    "a form that was %s carries its id and the change",
    (change) => {
      const payload = { formId: "form-1", change };

      expect(
        events["inquiries.form-changed"].parse({ ...personal, ...payload }),
      ).toEqual(payload);
    },
  );

  it.each([
    [
      "inquiries.status-changed",
      {
        workflow: "inquiries.inquiry",
        recordId: "inquiry-1",
        statusChangeId: "change-1",
        transition: "finish",
        from: "new",
        to: "done",
      },
    ],
    ["inquiries.assigned", { inquiryId: "inquiry-1", ownerId: "user-olga" }],
    ["inquiries.assigned", { inquiryId: "inquiry-1", ownerId: null }],
    ["inquiries.note-saved", { inquiryId: "inquiry-1" }],
    [
      "inquiries.contact-linked",
      { inquiryId: "inquiry-1", personId: "person-1", companyId: "company-1" },
    ],
    [
      "inquiries.contact-linked",
      { inquiryId: "inquiry-1", personId: "person-1", companyId: null },
    ],
    ["inquiries.settings-changed", { keepMonths: 24 }],
  ] as const)("%s carries %j and nothing else", (name, payload) => {
    expect(
      events[name].parse({
        ...personal,
        note: "SECRET-NOTE",
        result: "quote",
        ...payload,
      }),
    ).toEqual(payload);
  });

  it("refuse a change that is not known", () => {
    expect(
      events["inquiries.form-changed"].safeParse({
        formId: "form-1",
        change: "deleted",
      }).success,
    ).toBe(false);
  });
});

describe("the texts of inquiries", () => {
  it("have the same keys and the same values to fill in in en and pl", () => {
    expect(placeholdersOf(readMessages("pl"))).toEqual(
      placeholdersOf(readMessages("en")),
    );
  });

  it.each(["en", "pl"])("are never empty in %s", (locale) => {
    expect(
      textsOf(readMessages(locale)).filter(([, text]) => text.trim() === ""),
    ).toEqual([]);
  });

  it.each([
    [
      "en",
      {
        "form-sent": "Thank you. Your inquiry was sent",
        "form-consent-missing": "Tick the consent",
        errors: {
          "form-closed": "This form is closed",
          "too-many": "Too many inquiries. Try again later",
          "save-failed": "Could not save",
          "not-found": "This inquiry does not exist",
          "owner-not-member": "This person does not belong to the organization",
          "result-missing": "Choose how the inquiry ended",
          "already-linked": "This inquiry already has a person from contacts",
        },
        "status-new": "New",
        "status-in_progress": "In progress",
        "status-done": "Done",
        "status-spam": "Spam",
        "result-quote": "Quote",
        "result-answered": "Answered",
        "result-not-for-us": "Not for us",
        emails: {
          confirmation: { subject: "{organization}: we have your inquiry" },
          "new-inquiry": { subject: "New inquiry" },
        },
      },
    ],
    [
      "pl",
      {
        "form-sent": "Dziękujemy. Zapytanie zostało wysłane",
        "form-consent-missing": "Zaznacz zgodę",
        errors: {
          "form-closed": "Ten formularz jest nieczynny",
          "too-many": "Za dużo zgłoszeń. Spróbuj ponownie później",
          "save-failed": "Nie udało się zapisać",
          "not-found": "Nie ma takiego zapytania",
          "owner-not-member": "Ta osoba nie należy do organizacji",
          "result-missing": "Wybierz, jak zakończyło się zapytanie",
          "already-linked": "To zapytanie ma już osobę z kontaktów",
        },
        "status-new": "Nowe",
        "status-in_progress": "W toku",
        "status-done": "Zakończone",
        "status-spam": "Spam",
        "result-quote": "Oferta",
        "result-answered": "Odpowiedź",
        "result-not-for-us": "Nie dla nas",
        emails: {
          confirmation: { subject: "{organization}: mamy Twoje zapytanie" },
          "new-inquiry": { subject: "Nowe zapytanie" },
        },
      },
    ],
  ])("are those of the plan in %s", (locale, texts) => {
    expect(readMessages(locale)).toMatchObject(texts);
  });
});
