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

  it("is open to every role, and its links need the right to see contacts", () => {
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
        {
          id: "contacts.people",
          href: "/contacts/people",
          labelKey: "nav-people",
          permission: "contacts.view",
        },
        {
          id: "contacts.follow-ups",
          href: "/contacts/follow-ups",
          labelKey: "nav-follow-ups",
          order: 22,
          permission: "contacts.view",
        },
      ],
    });
  });

  it("lets a member see and edit, and only an owner or an admin archive, manage groups and reasons and erase", () => {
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
      "contacts.manage": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-manage",
      },
      "contacts.erase": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-erase",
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
        "contacts.create-person",
        "contacts.update-person",
        "contacts.archive-person",
        "contacts.restore-person",
        "contacts.erase-person",
        "contacts.link-person",
        "contacts.unlink-person",
        "contacts.set-primary-person",
        "contacts.add-entry",
        "contacts.update-entry",
        "contacts.delete-entry",
        "contacts.add-follow-up",
        "contacts.update-follow-up",
        "contacts.close-follow-up",
        "contacts.save-follow-up-reason",
        "contacts.add-follow-up-reasons",
        "contacts.delete-follow-up-reason",
        "contacts.save-group",
        "contacts.delete-group",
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
        { action: "contacts.person-created", labelKey: "audit-person-created" },
        { action: "contacts.person-updated", labelKey: "audit-person-updated" },
        { action: "contacts.person-linked", labelKey: "audit-person-linked" },
        {
          action: "contacts.person-unlinked",
          labelKey: "audit-person-unlinked",
        },
        { action: "contacts.person-erased", labelKey: "audit-person-erased" },
        { action: "contacts.entry-added", labelKey: "audit-entry-added" },
        { action: "contacts.entry-updated", labelKey: "audit-entry-updated" },
        { action: "contacts.entry-deleted", labelKey: "audit-entry-deleted" },
        {
          action: "contacts.follow-up-added",
          labelKey: "audit-follow-up-added",
        },
        {
          action: "contacts.follow-up-updated",
          labelKey: "audit-follow-up-updated",
        },
        {
          action: "contacts.follow-up-closed",
          labelKey: "audit-follow-up-closed",
        },
        {
          action: "contacts.follow-up-reason-saved",
          labelKey: "audit-follow-up-reason-saved",
        },
        {
          action: "contacts.follow-up-reason-deleted",
          labelKey: "audit-follow-up-reason-deleted",
        },
        { action: "contacts.group-saved", labelKey: "audit-group-saved" },
        { action: "contacts.group-deleted", labelKey: "audit-group-deleted" },
      ],
    });
  });

  it("has server slots for the sections on the pages of a company and a person, and for what can be made for a customer", () => {
    expect(slotDefinitions).toEqual([
      { id: "contacts.company.sections", kind: "server" },
      { id: "contacts.person.sections", kind: "server" },
      { id: "contacts.customer.actions", kind: "server" },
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
      "contacts.entry-added",
      "contacts.entry-deleted",
      "contacts.entry-updated",
      "contacts.follow-up-added",
      "contacts.follow-up-closed",
      "contacts.follow-up-reason-deleted",
      "contacts.follow-up-reason-saved",
      "contacts.follow-up-updated",
      "contacts.group-deleted",
      "contacts.group-saved",
      "contacts.person-archived",
      "contacts.person-created",
      "contacts.person-erased",
      "contacts.person-linked",
      "contacts.person-restored",
      "contacts.person-unlinked",
      "contacts.person-updated",
    ]);
    expect(keysOf(extensionPoints.slots)).toEqual([
      "contacts.company.sections",
      "contacts.customer.actions",
      "contacts.person.sections",
    ]);
  });
});

describe("the events of contacts", () => {
  const values = {
    name: "Northwind",
    city: "Gdynia",
    email: "office@northwind.example",
    firstName: "Anna",
    lastName: "Nowak",
    phone: "100",
    jobTitle: "Accountant",
    nameKey: "northwind",
    text: "Anna asked for a quote",
    occurredAt: "2027-03-01T10:00:00.000Z",
    authorName: "Marek",
    note: "Anna is on holiday",
    dueOn: "2027-03-10",
    assigneeId: "user-1",
  };

  it.each([
    ["contacts.company-created", { companyId: "company-1" }],
    [
      "contacts.company-updated",
      { companyId: "company-1", changedFields: ["city"] },
    ],
    ["contacts.company-archived", { recordId: "company-1" }],
    ["contacts.company-restored", { recordId: "company-1" }],
    ["contacts.person-created", { personId: "person-1" }],
    [
      "contacts.person-updated",
      { personId: "person-1", changedFields: ["lastName"] },
    ],
    ["contacts.person-archived", { recordId: "person-1" }],
    ["contacts.person-restored", { recordId: "person-1" }],
    [
      "contacts.person-linked",
      { companyId: "company-1", personId: "person-1" },
    ],
    [
      "contacts.person-unlinked",
      { companyId: "company-1", personId: "person-1" },
    ],
    ["contacts.person-erased", { personId: "person-1" }],
    [
      "contacts.entry-added",
      {
        entryId: "entry-1",
        companyId: "company-1",
        personId: null,
        kind: "call",
      },
    ],
    [
      "contacts.entry-updated",
      {
        entryId: "entry-1",
        companyId: null,
        personId: "person-1",
        changedFields: ["text"],
      },
    ],
    [
      "contacts.entry-deleted",
      { entryId: "entry-1", companyId: "company-1", personId: "person-1" },
    ],
    [
      "contacts.follow-up-added",
      { followUpId: "follow-up-1", companyId: "company-1", personId: null },
    ],
    [
      "contacts.follow-up-updated",
      {
        followUpId: "follow-up-1",
        companyId: null,
        personId: "person-1",
        changedFields: ["note"],
      },
    ],
    [
      "contacts.follow-up-closed",
      {
        followUpId: "follow-up-1",
        companyId: "company-1",
        personId: "person-1",
        outcome: "done",
      },
    ],
    ["contacts.follow-up-reason-saved", { reasonId: "reason-1" }],
    ["contacts.follow-up-reason-deleted", { reasonId: "reason-1" }],
    ["contacts.group-saved", { groupId: "group-1" }],
    ["contacts.group-deleted", { groupId: "group-1" }],
  ] as const)("%s carries no value of the record", (name, payload) => {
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
        "person-removed": "Removed person",
        "nav-follow-ups": "Follow-ups",
        "history-empty":
          "No contact yet. Write down the first call or meeting.",
        errors: {
          "company-not-found": "There is no such company",
          "owner-not-member": "This person does not belong to the organization",
          "save-failed": "The change could not be saved. Try again",
          "person-not-found": "There is no such person",
          "person-not-linked": "This person is not linked to the company",
          "person-erased": "The data of this person was removed",
          "group-not-found": "There is no such group",
          "group-in-use": "This group is in use",
          "group-name-taken": "A group with this name already exists",
          "reason-in-use":
            "This reason is used. Change it in the follow-ups first.",
          "reason-not-found": "There is no such reason",
          "reason-name-taken": "A reason with this name already exists",
          "follow-up-closed": "This follow-up is already closed.",
          "assignee-not-member":
            "This person is no longer in the organization.",
        },
      },
    ],
    [
      "pl",
      {
        "companies-empty": "Nie ma jeszcze firm. Dodaj pierwszą.",
        "companies-none-found": "Żadna firma nie pasuje do wyszukiwania.",
        "person-removed": "Osoba usunięta",
        "nav-follow-ups": "Powroty",
        "history-empty":
          "Brak kontaktów. Zapisz pierwszą rozmowę lub spotkanie.",
        errors: {
          "company-not-found": "Nie ma takiej firmy",
          "owner-not-member": "Ta osoba nie należy do organizacji",
          "save-failed": "Nie udało się zapisać zmiany. Spróbuj ponownie",
          "person-not-found": "Nie ma takiej osoby",
          "person-not-linked": "Ta osoba nie jest przypisana do firmy",
          "person-erased": "Dane tej osoby zostały usunięte",
          "group-not-found": "Nie ma takiej grupy",
          "group-in-use": "Ta grupa jest używana",
          "group-name-taken": "Grupa o tej nazwie już istnieje",
          "reason-in-use":
            "Ten powód jest używany. Najpierw zmień go w powrotach.",
          "reason-not-found": "Nie ma takiego powodu",
          "reason-name-taken": "Powód o tej nazwie już istnieje",
          "follow-up-closed": "Ten powrót jest już zamknięty.",
          "assignee-not-member": "Tej osoby nie ma już w organizacji.",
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
      "nav-people": expect.stringMatching(/\S/),
      "permission-manage": expect.stringMatching(/\S/),
      "permission-erase": expect.stringMatching(/\S/),
      "audit-person-created": expect.stringMatching(/\S/),
      "audit-person-updated": expect.stringMatching(/\S/),
      "audit-person-linked": expect.stringMatching(/\S/),
      "audit-person-unlinked": expect.stringMatching(/\S/),
      "audit-person-erased": expect.stringMatching(/\S/),
      "audit-entry-added": expect.stringMatching(/\S/),
      "audit-entry-updated": expect.stringMatching(/\S/),
      "audit-entry-deleted": expect.stringMatching(/\S/),
      "audit-follow-up-added": expect.stringMatching(/\S/),
      "audit-follow-up-updated": expect.stringMatching(/\S/),
      "audit-follow-up-closed": expect.stringMatching(/\S/),
      "audit-follow-up-reason-saved": expect.stringMatching(/\S/),
      "audit-follow-up-reason-deleted": expect.stringMatching(/\S/),
      "audit-group-saved": expect.stringMatching(/\S/),
      "audit-group-deleted": expect.stringMatching(/\S/),
    });
  });
});
