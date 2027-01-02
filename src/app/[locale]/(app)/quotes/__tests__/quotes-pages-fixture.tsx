import { createTranslator } from "next-intl";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import type { MarginFacts } from "@/features/catalog/api";
import catalogModule from "@/features/catalog/module";
import {
  CHOICES,
  DRAFT,
} from "@/features/quotes/components/__tests__/quote-data";
import {
  inQuotesApp,
  MESSAGES,
  OWNERS,
  resetQuotesUi,
  type Locale,
} from "@/features/quotes/components/__tests__/quotes-ui-fixture";
import type { AnswerDetails } from "@/features/quotes/contracts/answer.types";
import type {
  FormChoices,
  NewCustomer,
  QuoteDetails,
  QuoteRow,
  QuoteSettingsView,
} from "@/features/quotes/contracts/quote.types";
import quotesModule from "@/features/quotes/module";
import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { PaginatedResult } from "@/shared/types/common";

export const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const pageLocale: { value: Locale } = { value: "en" };

export const pageIntl = {
  setRequestLocale: (locale: Locale) => {
    pageLocale.value = locale;
  },
  getLocale: async () => pageLocale.value,
  getTranslations: async (namespace: "quotes") =>
    createTranslator({
      locale: pageLocale.value,
      messages: MESSAGES[pageLocale.value],
      namespace,
    }),
};

// WHY: every member may see and edit quotes by default, so a project that narrows it is needed here.
export const registry = {
  modules: [
    catalogModule,
    {
      ...quotesModule,
      permissions: {
        ...quotesModule.permissions,
        "quotes.view": {
          defaultRoles: ["owner", "admin"],
          labelKey: "permission-view",
        },
        "quotes.edit": {
          defaultRoles: ["owner", "admin"],
          labelKey: "permission-edit",
        },
        "quotes.send": {
          defaultRoles: ["owner", "admin"],
          labelKey: "permission-send",
        },
      },
    },
  ],
};

export const config = {
  default: {
    organizationRoles: {
      reader: {
        base: "member",
        permissions: ["quotes.view"],
        label: { en: "Reader" },
      },
      seller: {
        base: "member",
        permissions: ["quotes.view", "quotes.edit"],
        label: { en: "Seller" },
      },
      sender: {
        base: "member",
        permissions: ["quotes.view", "quotes.send"],
        label: { en: "Sender" },
      },
      head: {
        base: "member",
        permissions: ["quotes.view", "catalog.view-costs"],
        label: { en: "Head of sales" },
      },
      manager: {
        base: "member",
        permissions: ["quotes.view", "quotes.manage"],
        label: { en: "Manager of settings" },
      },
    },
  },
};

const PEOPLE = {
  owner: { orgRole: "owner", memberRole: "owner" },
  stranger: { orgRole: "member", memberRole: "member" },
  reader: { orgRole: "member", memberRole: "reader" },
  seller: { orgRole: "member", memberRole: "seller" },
  sender: { orgRole: "member", memberRole: "sender" },
  head: { orgRole: "member", memberRole: "head" },
  manager: { orgRole: "member", memberRole: "manager" },
} as const;

export type Person = keyof typeof PEOPLE;

export const session = {
  resolveOrgContext: vi.fn<() => Promise<OrgContext>>(),
};

export const queries = {
  quotes: vi.fn<(input: unknown) => Promise<PaginatedResult<QuoteRow>>>(),
  quote:
    vi.fn<
      (id: string, versionNumber?: number) => Promise<QuoteDetails | null>
    >(),
  changes:
    vi.fn<(id: string, versionNumber?: number) => Promise<TransitionView[]>>(),
  answer:
    vi.fn<
      (id: string, versionNumber?: number) => Promise<AnswerDetails | null>
    >(),
  margins:
    vi.fn<
      (
        id: string,
        versionNumber?: number,
      ) => Promise<ReadonlyMap<string, MarginFacts | null>>
    >(),
  settings: vi.fn<() => Promise<QuoteSettingsView>>(),
  choices: vi.fn<() => Promise<FormChoices>>(),
  salespeople: vi.fn<() => Promise<SelectOption[]>>(),
  company: vi.fn<(id: string) => Promise<SelectOption | null>>(),
  customer: vi.fn<(input: unknown) => Promise<NewCustomer | null>>(),
};

export const queryFiles = {
  quotes: { listQuotesQuery: queries.quotes },
  quote: { getQuoteQuery: queries.quote },
  changes: { getStatusChangesQuery: queries.changes },
  answer: { getAnswerQuery: queries.answer },
  margins: { getMarginsQuery: queries.margins },
  settings: { getSettingsQuery: queries.settings },
  choices: { getFormChoicesQuery: queries.choices },
  salespeople: { listSalespeopleQuery: queries.salespeople },
  company: { findCompanyOptionQuery: queries.company },
  customer: { getNewCustomerQuery: queries.customer },
};

export function signInAs(person: Person): void {
  session.resolveOrgContext.mockReset().mockResolvedValue({
    userId: "0190a000-0000-7000-8000-0000000000c1",
    organizationId: "0190a000-0000-7000-8000-00000000000a",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "America/New_York",
    ...PEOPLE[person],
  });
}

export function signOut(): void {
  session.resolveOrgContext
    .mockReset()
    .mockRejectedValue(new Error("NEXT_REDIRECT /sign-in"));
}

export function resetPages(): void {
  resetQuotesUi();
  vi.stubGlobal("fetch", async () =>
    Response.json({ items: [], totals: null }),
  );
  signInAs("owner");
  queries.quotes.mockReset().mockResolvedValue({
    items: [
      {
        id: DRAFT.id,
        number: "Q/1/2027",
        customer: { kind: "company", name: "Northwind Traders" },
        ownerName: "Olga Owner",
        currency: "EUR",
        status: "draft",
        validUntil: "2027-04-15",
        net: "200",
        tax: "43",
        gross: "243",
      },
    ],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
  });
  queries.quote.mockReset().mockResolvedValue(DRAFT);
  queries.changes.mockReset().mockResolvedValue([]);
  queries.answer.mockReset().mockResolvedValue(null);
  queries.margins.mockReset().mockResolvedValue(new Map());
  queries.settings.mockReset().mockResolvedValue({
    version: "2027-03-01T10:00:00.123Z",
    approvalsOn: true,
    maxDiscountPercent: "7.5",
    validForDays: 14,
    linkDaysAfterEnd: 60,
    consentText: {},
  });
  queries.choices.mockReset().mockResolvedValue(CHOICES);
  queries.salespeople.mockReset().mockResolvedValue(OWNERS);
  queries.company.mockReset().mockResolvedValue(null);
  queries.customer.mockReset().mockResolvedValue(null);
}

export function readQueries(): string[] {
  return Object.entries(queries)
    .filter(([, query]) => query.mock.calls.length > 0)
    .map(([name]) => name);
}

export function showPage(content: ReactNode, locale: Locale = "en") {
  return render(inQuotesApp(content, { locale }));
}
