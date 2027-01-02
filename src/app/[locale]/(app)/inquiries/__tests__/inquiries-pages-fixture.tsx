import { vi } from "vitest";
import {
  MEMBERS,
  resetInquiriesUi,
} from "@/features/inquiries/components/__tests__/inquiries-ui-fixture";
import {
  FIRST,
  INQUIRY,
} from "@/features/inquiries/components/__tests__/inquiry-data";
import type {
  InquiryDetails,
  InquiryRow,
} from "@/features/inquiries/contracts/inquiry.types";
import inquiriesModule from "@/features/inquiries/module";
import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { PaginatedResult } from "@/shared/types/common";
import { session } from "../forms/__tests__/forms-pages-fixture";

export {
  NOT_FOUND,
  pageIntl,
  session,
  showPage,
  signOut,
} from "../forms/__tests__/forms-pages-fixture";

// WHY: every member may see and edit inquiries by default, so a project that narrows it is needed here.
export const registry = {
  modules: [
    {
      ...inquiriesModule,
      permissions: {
        ...inquiriesModule.permissions,
        "inquiries.view": {
          defaultRoles: ["owner", "admin"],
          labelKey: "permission-view",
        },
        "inquiries.edit": {
          defaultRoles: ["owner", "admin"],
          labelKey: "permission-edit",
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
        permissions: ["inquiries.view"],
        label: { en: "Reader" },
      },
      clerk: {
        base: "member",
        permissions: ["inquiries.view", "inquiries.edit"],
        label: { en: "Clerk" },
      },
      manager: {
        base: "member",
        permissions: ["inquiries.view", "inquiries.manage"],
        label: { en: "Manager of forms" },
      },
    },
  },
};

const PEOPLE = {
  owner: { orgRole: "owner", memberRole: "owner" },
  stranger: { orgRole: "member", memberRole: "member" },
  reader: { orgRole: "member", memberRole: "reader" },
  clerk: { orgRole: "member", memberRole: "clerk" },
  manager: { orgRole: "member", memberRole: "manager" },
} as const;

export type Person = keyof typeof PEOPLE;

export const START: TransitionView = {
  name: "start",
  to: "in_progress",
  label: "Start",
  reason: null,
  destructive: false,
};

export const queries = {
  inquiries: vi.fn<(input: unknown) => Promise<PaginatedResult<InquiryRow>>>(),
  inquiry: vi.fn<(id: string) => Promise<InquiryDetails | null>>(),
  changes: vi.fn<(id: string) => Promise<TransitionView[]>>(),
  members: vi.fn<() => Promise<SelectOption[]>>(),
  forms: vi.fn<() => Promise<SelectOption[]>>(),
};

export const queryFiles = {
  inquiries: { listInquiriesQuery: queries.inquiries },
  inquiry: { getInquiryQuery: queries.inquiry },
  changes: { getStatusChangesQuery: queries.changes },
  members: { listMembersQuery: queries.members },
  forms: { listFormOptionsQuery: queries.forms },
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

export function resetPages(): void {
  resetInquiriesUi();
  signInAs("owner");
  queries.inquiries.mockReset().mockResolvedValue({
    items: [FIRST],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
  });
  queries.inquiry.mockReset().mockResolvedValue(INQUIRY);
  queries.changes.mockReset().mockResolvedValue([START]);
  queries.members.mockReset().mockResolvedValue(MEMBERS);
  queries.forms.mockReset().mockResolvedValue([
    { value: "0190a000-0000-7000-8000-000000000001", label: "Website" },
    { value: "0190a000-0000-7000-8000-000000000002", label: "Old fair" },
  ]);
}

export function readQueries(): string[] {
  return Object.entries(queries)
    .filter(([, query]) => query.mock.calls.length > 0)
    .map(([name]) => name);
}
