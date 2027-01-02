import { render } from "@testing-library/react";
import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import { vi } from "vitest";
import {
  inInquiriesApp,
  MEMBERS,
  MESSAGES,
  OPEN_ROW,
  resetInquiriesUi,
  WEBSITE,
  type Locale,
} from "@/features/inquiries/components/__tests__/inquiries-ui-fixture";
import type {
  InquiryFormDetails,
  InquiryFormRow,
} from "@/features/inquiries/contracts/form.types";
import type { InquirySettingsView } from "@/features/inquiries/contracts/inquiry.types";
import inquiriesModule from "@/features/inquiries/module";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { SelectOption } from "@/shared/lib/options/select-option";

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
      namespace: "inquiries",
    }),
};

export const registry = { modules: [inquiriesModule] };

export const config = {
  default: {
    organizationRoles: {
      editor: {
        base: "member",
        permissions: ["inquiries.manage"],
        label: { en: "Editor of forms" },
      },
      clerk: { base: "member", permissions: [], label: { en: "Clerk" } },
    },
  },
};

const PEOPLE = {
  owner: { orgRole: "owner", memberRole: "owner" },
  admin: { orgRole: "admin", memberRole: "admin" },
  editor: { orgRole: "member", memberRole: "editor" },
  clerk: { orgRole: "member", memberRole: "clerk" },
  member: { orgRole: "member", memberRole: "member" },
} as const;

export type Person = keyof typeof PEOPLE;

export const session = {
  resolveOrgContext: vi.fn<() => Promise<OrgContext>>(),
};

export const queries = {
  forms: vi.fn<() => Promise<InquiryFormRow[]>>(),
  form: vi.fn<(id: string) => Promise<InquiryFormDetails | null>>(),
  members: vi.fn<() => Promise<SelectOption[]>>(),
  settings: vi.fn<() => Promise<InquirySettingsView>>(),
};

export const queryFiles = {
  forms: { listFormsQuery: queries.forms },
  form: { getFormQuery: queries.form },
  members: { listMembersQuery: queries.members },
  settings: { getSettingsQuery: queries.settings },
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
  resetInquiriesUi();
  signInAs("owner");
  queries.forms.mockReset().mockResolvedValue([OPEN_ROW]);
  queries.form.mockReset().mockResolvedValue(WEBSITE);
  queries.members.mockReset().mockResolvedValue(MEMBERS);
  queries.settings
    .mockReset()
    .mockResolvedValue({ version: null, keepMonths: 12 });
}

export function readQueries(): string[] {
  return Object.entries(queries)
    .filter(([, query]) => query.mock.calls.length > 0)
    .map(([name]) => name);
}

export function showPage(content: ReactNode, locale: Locale = "en") {
  return render(inInquiriesApp(content, { locale }));
}
