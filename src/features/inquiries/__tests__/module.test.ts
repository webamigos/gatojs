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
  it("is registered once and requires no other module", () => {
    expect(modules.filter(({ key }) => key === "inquiries")).toHaveLength(1);
    expect(inquiriesModule).not.toHaveProperty("requires");
  });

  it("shows its link only to somebody who may manage forms", () => {
    expect(inquiriesModule).toMatchObject({
      key: "inquiries",
      roles: ["owner", "admin", "member"],
      routePrefixes: ["/inquiries"],
      nav: [
        {
          id: "inquiries.forms",
          href: "/inquiries/forms",
          labelKey: "nav-forms",
          permission: "inquiries.manage",
        },
      ],
    });
  });

  it("gives the forms to an owner and an admin, and not to a member", () => {
    expect(inquiriesModule.permissions).toEqual({
      "inquiries.manage": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-manage",
      },
    });
  });

  it("declares five commands, its entry of the log and two events", () => {
    expect(inquiriesModule.commands).toEqual([
      "inquiries.create-form",
      "inquiries.update-form",
      "inquiries.change-form-address",
      "inquiries.close-form",
      "inquiries.open-form",
    ]);
    expect(inquiriesModule.auditActions).toEqual([
      { action: "inquiries.form-changed", labelKey: "audit-form-changed" },
    ]);
    expect(inquiriesKeys(extensionPoints.events)).toEqual([
      "inquiries.form-changed",
      "inquiries.received",
    ]);
    expect(inquiriesKeys(extensionPoints.commands)).toEqual([
      "inquiries.change-form-address",
      "inquiries.close-form",
      "inquiries.create-form",
      "inquiries.open-form",
      "inquiries.update-form",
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
        },
      },
    ],
  ])("are those of the plan in %s", (locale, texts) => {
    expect(readMessages(locale)).toMatchObject(texts);
  });
});
