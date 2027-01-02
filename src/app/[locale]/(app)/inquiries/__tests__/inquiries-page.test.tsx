import { screen } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(await import("./inquiries-pages-fixture")).pageIntl,
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  ...(
    await import("@/features/inquiries/components/__tests__/inquiries-ui-fixture")
  ).navigation,
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(await import("./inquiries-pages-fixture")).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(await import("./inquiries-pages-fixture")).registry,
}));
vi.mock("@/shared/lib/auth/require-module-access", async () => ({
  ...(await import("./inquiries-pages-fixture")).session,
}));
vi.mock(
  "@/features/inquiries/services/queries/list-inquiries-query",
  async () => (await import("./inquiries-pages-fixture")).queryFiles.inquiries,
);
vi.mock(
  "@/features/inquiries/services/queries/list-members-query",
  async () => (await import("./inquiries-pages-fixture")).queryFiles.members,
);
vi.mock(
  "@/features/inquiries/services/queries/list-form-options-query",
  async () => (await import("./inquiries-pages-fixture")).queryFiles.forms,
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

import {
  prepareBrowser,
  type Locale,
} from "@/features/inquiries/components/__tests__/inquiries-ui-fixture";
import InquiriesPage from "../page";
import {
  NOT_FOUND,
  queries,
  readQueries,
  resetPages,
  showPage,
  signInAs,
  signOut,
  type Person,
} from "./inquiries-pages-fixture";

type Search = Record<string, string | string[] | undefined>;

const page = (search: Search = {}, locale: Locale = "en") =>
  InquiriesPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });

beforeAll(prepareBrowser);

beforeEach(resetPages);

describe("/inquiries", () => {
  it.each([
    ["en", "Inquiries", "Inquiry forms", "New and in progress"],
    ["pl", "Zapytania", "Formularze zapytań", "Nowe i w toku"],
  ] as const)(
    "has in %s a heading, a way to the forms and the list",
    async (locale, title, forms, status) => {
      showPage(await page({}, locale), locale);

      expect(
        screen.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      expect(screen.getByRole("link", { name: forms })).toHaveAttribute(
        "href",
        "/inquiries/forms",
      );
      expect(screen.getByPlaceholderText(status)).toHaveValue("");
      expect(screen.getByRole("link", { name: "Anna Kowalska" })).toBeVisible();
    },
  );

  it("shows what the address asks for", async () => {
    showPage(
      await page({
        search: "anna",
        status: "all",
        ownerId: "0190a000-0000-7000-8000-0000000000c2",
        formId: "0190a000-0000-7000-8000-000000000002",
      }),
    );

    expect(queries.inquiries).toHaveBeenCalledOnce();
    expect(queries.inquiries.mock.calls[0]?.[0]).toMatchObject({
      search: "anna",
      status: "all",
      ownerId: "0190a000-0000-7000-8000-0000000000c2",
      formId: "0190a000-0000-7000-8000-000000000002",
    });
    expect(screen.getByRole("searchbox")).toHaveValue("anna");
    expect(screen.getByPlaceholderText("New and in progress")).toHaveValue(
      "All except spam",
    );
    expect(screen.getByPlaceholderText("All people")).toHaveValue(
      "Marta Nowak",
    );
    expect(screen.getByPlaceholderText("All forms")).toHaveValue("Old fair");
  });

  it("shows an unknown status in the address as no filter", async () => {
    showPage(await page({ status: "deleted", ownerId: "not-an-id" }));

    expect(screen.getByPlaceholderText("New and in progress")).toHaveValue("");
    expect(screen.getByPlaceholderText("All people")).toHaveValue("");
  });

  it.each<[Person, number]>([
    ["owner", 1],
    ["manager", 1],
    ["clerk", 0],
    ["reader", 0],
  ])("shows the %s the way to the forms %i times", async (person, times) => {
    signInAs(person);

    showPage(await page());

    expect(screen.getByRole("link", { name: "Anna Kowalska" })).toBeVisible();
    expect(
      screen.queryAllByRole("link", { name: "Inquiry forms" }),
    ).toHaveLength(times);
  });

  it("does not exist for a person who may not see inquiries", async () => {
    signInAs("stranger");

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(readQueries()).toEqual([]);
  });

  it("reads nothing for a visitor without a session", async () => {
    signOut();

    await expect(page()).rejects.toThrow("NEXT_REDIRECT /sign-in");
    expect(readQueries()).toEqual([]);
  });
});
