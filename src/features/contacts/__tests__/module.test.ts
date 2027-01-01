import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extensionPoints } from "@/extension-points.generated";
import { modules } from "@/modules.data.generated";
import { events } from "../events";
import contactsModule from "../module";
import { slotDefinitions } from "../slots";

function readMessages(locale: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(__dirname, "..", "i18n", `${locale}.json`), "utf8"),
  ) as Record<string, unknown>;
}

function textsOf(messages: Record<string, unknown>): [string, unknown][] {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === "object" && value !== null
      ? textsOf(value as Record<string, unknown>).map(
          ([inner, text]): [string, unknown] => [`${key}.${inner}`, text],
        )
      : [[key, value] as [string, unknown]],
  );
}

describe("the contacts module", () => {
  it("is registered once", () => {
    expect(modules.filter(({ key }) => key === "contacts")).toHaveLength(1);
  });

  it("is open to every role, and its link needs the right to see companies", () => {
    expect(contactsModule).toMatchObject({
      key: "contacts",
      roles: ["owner", "admin", "member"],
      routePrefixes: ["/contacts"],
      nav: [
        {
          id: "contacts.companies",
          href: "/contacts/companies",
          labelKey: "nav-companies",
          permission: "contacts.view",
        },
      ],
    });
  });

  it("lets a member see and edit, and only an owner or an admin archive", () => {
    expect(contactsModule.permissions).toEqual({
      "contacts.view": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-view",
      },
      "contacts.edit": {
        defaultRoles: ["owner", "admin", "member"],
        labelKey: "permission-edit",
      },
      "contacts.archive": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-archive",
      },
    });
  });

  it("declares its commands and the audit actions of its own", () => {
    expect(contactsModule).toMatchObject({
      commands: [
        "contacts.create-company",
        "contacts.update-company",
        "contacts.archive-company",
        "contacts.restore-company",
      ],
      auditActions: [
        {
          action: "contacts.company-created",
          labelKey: "audit-company-created",
        },
        {
          action: "contacts.company-updated",
          labelKey: "audit-company-updated",
        },
      ],
    });
  });

  it("has one server slot, for the sections on the page of a company", () => {
    expect(slotDefinitions).toEqual([
      { id: "contacts.company.sections", kind: "server" },
    ]);
  });

  it("is in the catalog of extension points", () => {
    const keysOf = (points: readonly { key: string }[]) =>
      points
        .map(({ key }) => key)
        .filter((key) => key.startsWith("contacts."))
        .toSorted();

    expect(keysOf(extensionPoints.events)).toEqual([
      "contacts.company-archived",
      "contacts.company-created",
      "contacts.company-restored",
      "contacts.company-updated",
    ]);
    expect(keysOf(extensionPoints.slots)).toEqual([
      "contacts.company.sections",
    ]);
  });
});

describe("the events of a company", () => {
  const values = {
    name: "Northwind",
    city: "Gdynia",
    email: "office@northwind.example",
  };

  it.each([
    ["contacts.company-created", { companyId: "company-1" }],
    [
      "contacts.company-updated",
      { companyId: "company-1", changedFields: ["city"] },
    ],
    ["contacts.company-archived", { recordId: "company-1" }],
    ["contacts.company-restored", { recordId: "company-1" }],
  ] as const)("%s carries no value of a company", (name, payload) => {
    expect(
      events[name].parse({ ...values, duplicateOfId: "company-2", ...payload }),
    ).toEqual(payload);
  });
});

describe("the texts of contacts", () => {
  it("have the same keys in en and pl, and none is empty", () => {
    const english = textsOf(readMessages("en"));
    const polish = textsOf(readMessages("pl"));

    expect(polish.map(([key]) => key)).toEqual(english.map(([key]) => key));
    expect(
      [...english, ...polish].filter(
        ([, text]) => typeof text !== "string" || text.trim() === "",
      ),
    ).toEqual([]);
  });

  it.each([
    [
      "en",
      {
        "companies-empty": "No companies yet. Add the first one.",
        "companies-none-found": "No company matches the search.",
        errors: {
          "company-not-found": "There is no such company",
          "owner-not-member": "This person does not belong to the organization",
          "save-failed": "The company could not be saved. Try again",
        },
      },
    ],
    [
      "pl",
      {
        "companies-empty": "Nie ma jeszcze firm. Dodaj pierwszą.",
        "companies-none-found": "Żadna firma nie pasuje do wyszukiwania.",
        errors: {
          "company-not-found": "Nie ma takiej firmy",
          "owner-not-member": "Ta osoba nie należy do organizacji",
          "save-failed": "Nie udało się zapisać firmy. Spróbuj ponownie",
        },
      },
    ],
  ])("are those of the spec in %s", (locale, texts) => {
    expect(readMessages(locale)).toMatchObject(texts);
  });

  it.each(["en", "pl"])("name in %s every label of the module", (locale) => {
    expect(readMessages(locale)).toMatchObject({
      "nav-companies": expect.stringMatching(/\S/),
      "permission-view": expect.stringMatching(/\S/),
      "permission-edit": expect.stringMatching(/\S/),
      "permission-archive": expect.stringMatching(/\S/),
      "audit-company-created": expect.stringMatching(/\S/),
      "audit-company-updated": expect.stringMatching(/\S/),
    });
  });
});
