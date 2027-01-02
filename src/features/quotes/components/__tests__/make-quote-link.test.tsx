import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", async () => ({
  ...(
    await import("@/app/[locale]/(app)/quotes/__tests__/quotes-pages-fixture")
  ).pageIntl,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/gato.config", async () => ({
  ...(
    await import("@/app/[locale]/(app)/quotes/__tests__/quotes-pages-fixture")
  ).config,
}));
vi.mock("@/modules.data.generated", async () => ({
  ...(
    await import("@/app/[locale]/(app)/quotes/__tests__/quotes-pages-fixture")
  ).registry,
}));
vi.mock("@/shared/lib/auth/org-context", async () => ({
  getOrgContext: (
    await import("@/app/[locale]/(app)/quotes/__tests__/quotes-pages-fixture")
  ).session.resolveOrgContext,
}));

import {
  pageIntl,
  resetPages,
  showPage,
  signInAs,
} from "@/app/[locale]/(app)/quotes/__tests__/quotes-pages-fixture";
import { slots } from "../../slots";
import MakeQuoteLink from "../make-quote-link";
import { ANNA_ID, NORTHWIND_ID, type Locale } from "./quotes-ui-fixture";

interface Customer {
  companyId: string | null;
  personId: string | null;
}

const BOTH: Customer = { companyId: NORTHWIND_ID, personId: ANNA_ID };

async function show(customer: Customer, locale: Locale = "en") {
  pageIntl.setRequestLocale(locale);
  return showPage(await MakeQuoteLink(customer), locale);
}

function address(): { path: string; params: [string, string][] } {
  const href = screen.getByRole("link").getAttribute("href") ?? "";
  const { pathname, searchParams } = new URL(href, "https://app.example");
  return { path: pathname, params: [...searchParams].toSorted() };
}

beforeEach(resetPages);

describe("the link that makes a quote for a contact", () => {
  it.each([
    ["en", "Make a quote"],
    ["pl", "Przygotuj ofertę"],
  ] as const)("is named in %s", async (locale, name) => {
    await show(BOTH, locale);

    expect(screen.getByRole("link", { name })).toBeVisible();
  });

  it("has the company and the person", async () => {
    await show(BOTH);

    expect(address()).toEqual({
      path: "/quotes/new",
      params: [
        ["companyId", "0190a000-0000-7000-8000-000000000301"],
        ["personId", "0190a000-0000-7000-8000-000000000401"],
      ],
    });
  });

  it("has only the company when there is no person", async () => {
    await show({ companyId: NORTHWIND_ID, personId: null });

    expect(address()).toEqual({
      path: "/quotes/new",
      params: [["companyId", "0190a000-0000-7000-8000-000000000301"]],
    });
  });

  it("has only the person when there is no company", async () => {
    await show({ companyId: null, personId: ANNA_ID });

    expect(address()).toEqual({
      path: "/quotes/new",
      params: [["personId", "0190a000-0000-7000-8000-000000000401"]],
    });
  });

  it("is there for a role that may edit quotes", async () => {
    signInAs("seller");

    await show(BOTH);

    expect(screen.getByRole("link", { name: "Make a quote" })).toBeVisible();
  });

  it.each(["stranger", "reader", "sender", "manager"] as const)(
    "is not there for the %s, who may not edit quotes",
    async (person) => {
      signInAs(person);

      const { container } = await show(BOTH);

      expect(container).toBeEmptyDOMElement();
    },
  );
});

describe("the place of the link that makes a quote", () => {
  it("is among the actions for a customer from contacts", async () => {
    expect(slots).toMatchObject([
      {
        slot: "contacts.customer.actions",
        id: "quotes.make-quote",
        priority: 50,
      },
    ]);
    await expect(slots[0]?.component()).resolves.toMatchObject({
      default: MakeQuoteLink,
    });
  });
});
