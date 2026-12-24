import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import organizationsPl from "../../i18n/pl.json";
import organizationsEn from "../../i18n/en.json";
import type {
  OrganizationInvitationRow,
  OrganizationMemberRow,
} from "../../contracts/organization-members.types";

const {
  mockInviteMember,
  mockUpdateMemberRole,
  mockToastError,
  mockToastSuccess,
} = vi.hoisted(() => ({
  mockInviteMember: vi.fn(),
  mockUpdateMemberRole: vi.fn(),
  mockToastError: vi.fn(),
  mockToastSuccess: vi.fn(),
}));

vi.mock("../../services/commands/resend-invitation-command", () => ({
  resendInvitationCommand: vi.fn(),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    organization: {
      inviteMember: mockInviteMember,
      removeMember: vi.fn(),
      cancelInvitation: vi.fn(),
      updateMemberRole: mockUpdateMemberRole,
    },
  },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  return { modules: fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE) };
});

import { OrganizationMembers } from "../organization-members";
import { OLDEST_FIRST, onlyPage } from "./members-page-fixture";

const MESSAGES = {
  en: { ...coreEn, organizations: organizationsEn },
  pl: { ...corePl, organizations: organizationsPl },
};

function row(
  overrides: Partial<OrganizationMemberRow> &
    Pick<OrganizationMemberRow, "memberId" | "userId" | "role" | "email">,
): OrganizationMemberRow {
  return {
    name: overrides.email.split("@")[0] ?? "someone",
    suspended: false,
    assignableRoles: [],
    ...overrides,
  };
}

const ADMIN_SELF = row({
  memberId: "m-admin",
  userId: "admin-1",
  email: "admin@acme.test",
  role: "admin",
});

function invitation(
  overrides: Pick<OrganizationInvitationRow, "id" | "email" | "role">,
): OrganizationInvitationRow {
  return { status: "pending", expiresAt: null, expired: false, ...overrides };
}

function renderMembers(input: {
  locale?: "en" | "pl";
  invitations?: OrganizationInvitationRow[];
}) {
  const locale = input.locale ?? "en";
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <OrganizationMembers
        organizationName="Acme"
        currentUserId="admin-1"
        currentRole="admin"
        result={onlyPage([ADMIN_SELF])}
        filters={OLDEST_FIRST}
        invitations={input.invitations ?? []}
        inviteRoles={["admin", "member", "office-admin"]}
      />
    </TestIntlProvider>,
  );
}

function invitationRowOf(email: string): HTMLElement {
  const item = screen.getByText(email).closest("li");
  if (!(item instanceof HTMLElement)) {
    throw new Error(`No invitation row for ${email}`);
  }
  return item;
}

function inviteForm(): HTMLElement {
  const form = screen.getByLabelText("Email").closest("form");
  if (!(form instanceof HTMLElement)) {
    throw new Error("No invite form");
  }
  return form;
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

describe("OrganizationMembers role labels of invitations", () => {
  it("shows a pending office-admin invitation as Office admin", () => {
    renderMembers({
      invitations: [
        invitation({
          id: "inv-office",
          email: "office@acme.test",
          role: "office-admin",
        }),
      ],
    });

    const item = invitationRowOf("office@acme.test");
    expect(within(item).getByText("Office admin")).toBeInTheDocument();
    expect(within(item).queryByText("office-admin")).toBeNull();
  });

  it("shows a pending accountant invitation as Księgowy in pl", () => {
    renderMembers({
      locale: "pl",
      invitations: [
        invitation({
          id: "inv-accountant",
          email: "accountant@acme.test",
          role: "accountant",
        }),
      ],
    });

    const item = invitationRowOf("accountant@acme.test");
    expect(within(item).getByText("Księgowy")).toBeInTheDocument();
    expect(within(item).queryByText("accountant")).toBeNull();
  });

  it("shows Member on the invitation role picker before any choice", () => {
    renderMembers({});

    const trigger = within(inviteForm()).getByRole("combobox");
    expect(trigger).toHaveTextContent("Member");
    expect(trigger).not.toHaveTextContent("member");
  });
});
