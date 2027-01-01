import { createTranslator } from "next-intl";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import {
  inContactsApp,
  MESSAGES,
  type Locale,
} from "@/features/contacts/components/__tests__/contacts-ui-fixture";
import type {
  CompanyDetails,
  CompanyRow,
} from "@/features/contacts/contracts/company.types";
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
  getTranslations: async () =>
    createTranslator({
      locale: pageLocale.value,
      messages: MESSAGES[pageLocale.value],
      namespace: "contacts",
    }),
};

export const registry = {
  modules: [
    {
      key: "contacts",
      nav: [],
      routePrefixes: ["/contacts"],
      roles: ["owner", "admin", "member"],
      permissions: {
        "contacts.view": {
          defaultRoles: ["owner", "admin", "member"],
          labelKey: "permission-view",
        },
        "contacts.edit": {
          defaultRoles: ["owner", "admin"],
          labelKey: "permission-edit",
        },
        "contacts.archive": {
          defaultRoles: ["owner"],
          labelKey: "permission-archive",
        },
      },
    },
  ],
};

export const config = {
  default: {
    organizationRoles: {
      assistant: {
        base: "member",
        permissions: ["contacts.edit"],
        label: { en: "Assistant" },
      },
      archivist: {
        base: "member",
        permissions: ["contacts.archive"],
        label: { en: "Archivist" },
      },
    },
  },
};

const PEOPLE = {
  owner: { orgRole: "owner", memberRole: "owner" },
  reader: { orgRole: "member", memberRole: "member" },
  assistant: { orgRole: "member", memberRole: "assistant" },
  archivist: { orgRole: "member", memberRole: "archivist" },
} as const;

export const session = {
  resolveOrgContext: vi.fn<() => Promise<OrgContext>>(),
};

export const queries = {
  list: vi.fn<(input: unknown) => Promise<PaginatedResult<CompanyRow>>>(),
  owners: vi.fn<() => Promise<SelectOption[]>>(),
  company: vi.fn<(id: string) => Promise<CompanyDetails | null>>(),
};

export function signInAs(person: keyof typeof PEOPLE): void {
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

export function showPage(content: ReactNode, locale: Locale = "en") {
  return render(inContactsApp(content, { locale }));
}
