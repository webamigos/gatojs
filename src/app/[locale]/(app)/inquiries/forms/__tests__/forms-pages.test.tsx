import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("./forms-pages-fixture")).pageIntl,
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("./forms-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("./forms-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("./forms-pages-fixture")).session,
}));
vi.mock(
  "@/features/inquiries/services/queries/list-forms-query",
  async () => (await import("./forms-pages-fixture")).queryFiles.forms,
);
vi.mock(
  "@/features/inquiries/services/queries/get-form-query",
  async () => (await import("./forms-pages-fixture")).queryFiles.form,
);
vi.mock(
  "@/features/inquiries/services/queries/list-members-query",
  async () => (await import("./forms-pages-fixture")).queryFiles.members,
);
vi.mock(
  "@/features/inquiries/services/queries/get-settings-query",
  async () => (await import("./forms-pages-fixture")).queryFiles.settings,
);
vi.mock(
  "@/features/inquiries/services/commands/update-settings-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.updateSettings,
);
vi.mock(
  "sonner",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).sonner,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).routing,
);
vi.mock(
  "@/features/inquiries/services/commands/create-form-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.createForm,
);
vi.mock(
  "@/features/inquiries/services/commands/update-form-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.updateForm,
);
vi.mock(
  "@/features/inquiries/services/commands/change-form-address-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.changeAddress,
);
vi.mock(
  "@/features/inquiries/services/commands/close-form-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.closeForm,
);
vi.mock(
  "@/features/inquiries/services/commands/open-form-command",
  async () =>
    (
      await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
    ).commandFiles.openForm,
);

import {
  FORM_ID,
  FORM_URL,
  MARTA_ID,
  prepareBrowser,
  region,
  textbox,
  type Locale,
} from "@/features/inquiries/components/__tests__/inquiries-ui-fixture";
import FormPage from "../[id]/page";
import NewFormPage from "../new/page";
import FormsPage from "../page";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
} from "./forms-pages-fixture";

const PAGES = {
  list: (locale: Locale = "en") =>
    FormsPage({ params: Promise.resolve({ locale }) }),
  new: (locale: Locale = "en") =>
    NewFormPage({ params: Promise.resolve({ locale }) }),
  one: (locale: Locale = "en") =>
    FormPage({ params: Promise.resolve({ locale, id: FORM_ID }) }),
};

const notified = () =>
  screen
    .queryAllByRole("button", { name: /^Remove: / })
    .map((remove) => remove.getAttribute("aria-label"));

const NAMES = ["list", "new", "one"] as const;

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe.each(NAMES)("the page %s of inquiry forms", (name) => {
  it.each(["owner", "admin", "editor"] as const)(
    "opens for the %s",
    async (person) => {
      signInAs(person);

      await expect(PAGES[name]()).resolves.toBeDefined();
    },
  );

  it.each(["member", "clerk"] as const)(
    "does not exist for the %s, who may not manage forms",
    async (person) => {
      signInAs(person);

      await expect(PAGES[name]()).rejects.toMatchObject(NOT_FOUND);
      expect(readQueries()).toEqual([]);
    },
  );

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(PAGES[name]()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});

describe("/inquiries/forms", () => {
  it.each([
    ["en", "Inquiry forms", "Add a form", "Address of the form: Website"],
    [
      "pl",
      "Formularze zapytań",
      "Dodaj formularz",
      "Adres formularza: Website",
    ],
  ] as const)(
    "has in %s a heading, a way to a new form and the forms",
    async (locale, title, add, address) => {
      showPage(await PAGES.list(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      expect(screen.getByRole("link", { name: add })).toHaveAttribute(
        "href",
        "/inquiries/forms/new",
      );
      expect(textbox(address)).toHaveValue(FORM_URL);
    },
  );

  it.each([
    ["en", "Inquiries"],
    ["pl", "Zapytania"],
  ] as const)("has in %s a way back to inquiries", async (locale, back) => {
    showPage(await PAGES.list(locale), locale);

    expect(screen.getByRole("link", { name: back })).toHaveAttribute(
      "href",
      "/inquiries",
    );
  });
});

describe("the time of keeping inquiries on /inquiries/forms", () => {
  it.each([
    ["en", "Deleting old inquiries", /^Months to keep finished inquiries/],
    [
      "pl",
      "Usuwanie starych zapytań",
      /^Ile miesięcy trzymać zakończone zapytania/,
    ],
  ] as const)(
    "is in %s the saved number of months",
    async (locale, title, field) => {
      queries.settings.mockResolvedValue({
        version: "2027-03-01T10:00:00.123Z",
        keepMonths: 24,
      });

      showPage(await PAGES.list(locale), locale);

      expect(region(title)).toContainElement(textbox(field));
      expect(textbox(field)).toHaveValue("24");
    },
  );

  it("is 12 months before anybody sets it", async () => {
    showPage(await PAGES.list());

    expect(textbox(/^Months to keep finished inquiries/)).toHaveValue("12");
  });
});

describe("/inquiries/forms/new", () => {
  it.each([
    ["en", "New form", "Inquiry forms", /^Title/],
    ["pl", "Nowy formularz", "Formularze zapytań", /^Tytuł/],
  ] as const)(
    "has in %s a heading, a way back and an empty title",
    async (locale, title, back, field) => {
      showPage(await PAGES.new(locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      expect(screen.getByRole("link", { name: back })).toHaveAttribute(
        "href",
        "/inquiries/forms",
      );
      expect(textbox(field)).toHaveValue("");
    },
  );

  it("tells the person who adds the form about new inquiries", async () => {
    showPage(await PAGES.new());

    expect(notified()).toEqual(["Remove: Olga Owner"]);
  });

  it("tells nobody when the person who adds the form is not a member", async () => {
    queries.members.mockResolvedValue([
      { value: MARTA_ID, label: "Marta Nowak" },
    ]);

    showPage(await PAGES.new());

    expect(textbox(/^Title/)).toBeVisible();
    expect(notified()).toEqual([]);
  });
});

describe("/inquiries/forms/<id>", () => {
  it("has the title of the form, its address, a way back and the saved values", async () => {
    showPage(await PAGES.one());

    expect(
      screen.getByRole("heading", { level: 1, name: "Website" }),
    ).toBeVisible();
    expect(textbox("Address of the form: Website")).toHaveValue(FORM_URL);
    expect(screen.getByRole("link", { name: "Inquiry forms" })).toHaveAttribute(
      "href",
      "/inquiries/forms",
    );
    expect(textbox(/^Title/)).toHaveValue("Website");
    expect(notified()).toEqual(["Remove: Marta Nowak"]);
  });

  it("reads the form from the address of the page", async () => {
    await PAGES.one();

    expect(queries.form.mock.calls).toEqual([
      ["0190a000-0000-7000-8000-000000000001"],
    ]);
  });

  it("does not exist for an unknown form", async () => {
    queries.form.mockResolvedValue(null);

    await expect(PAGES.one()).rejects.toMatchObject(NOT_FOUND);
  });
});
