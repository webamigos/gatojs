import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import coreMessages from "@/app/messages/en.json";
import organizationsMessages from "@/features/organizations/i18n/en.json";
import type { UserAccountListItem } from "@/features/users/contracts/user-account.types";
import usersMessages from "@/features/users/i18n/en.json";
import { TestIntlProvider } from "@/test/intl";
import peopleMessages from "../i18n/en.json";

vi.mock("@/features/users/services/commands/ban-user-command", () => ({
  banUserCommand: vi.fn(),
}));
vi.mock("@/features/users/services/commands/unban-user-command", () => ({
  unbanUserCommand: vi.fn(),
}));
vi.mock(
  "@/features/users/services/commands/send-password-reset-command",
  () => ({ sendPasswordResetCommand: vi.fn() }),
);
vi.mock(
  "@/features/users/services/commands/revoke-user-sessions-command",
  () => ({ revokeUserSessionsCommand: vi.fn() }),
);
vi.mock("@/features/users/services/commands/reset-two-factor-command", () => ({
  resetTwoFactorCommand: vi.fn(),
}));
vi.mock(
  "@/features/users/services/commands/start-impersonation-command",
  () => ({ startImpersonationCommand: vi.fn() }),
);
vi.mock(
  "@/features/users/services/commands/set-organization-role-command",
  () => ({ setOrganizationRoleCommand: vi.fn() }),
);
vi.mock("@/features/users/services/commands/invite-user-command", () => ({
  inviteUserCommand: vi.fn(),
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({ authClient: {} }));

import { UsersManager } from "@/features/users/components/users-manager";

const ANN: UserAccountListItem = {
  id: "u-51",
  name: "Ann",
  email: "ann@example.com",
  role: "user",
  emailVerified: true,
  createdAt: new Date("2026-01-02T00:00:00Z"),
  suspended: false,
  banReason: null,
  banExpires: null,
  organizationRole: null,
  twoFactorEnabled: false,
};
const BOB: UserAccountListItem = {
  ...ANN,
  id: "u-52",
  name: "Bob",
  email: "bob@example.com",
};

function renderSecondPage() {
  render(
    <TestIntlProvider
      locale="en"
      messages={{
        ...coreMessages,
        users: usersMessages,
        organizations: organizationsMessages,
        people: peopleMessages,
      }}
    >
      <UsersManager
        result={{
          items: [ANN, BOB],
          totalItems: 52,
          totalPages: 2,
          currentPage: 2,
          pageSize: 50,
        }}
        filters={{
          page: 2,
          pageSize: 50,
          sortBy: "createdAt",
          sortDir: "desc",
          search: undefined,
          status: undefined,
        }}
        currentUserId="admin-1"
        currentUserRole="admin"
        adminImpersonation={false}
        impersonating={false}
        organizationId="org-1"
        currentOrgRole={null}
        multiOrg={false}
        roles={["admin", "member"]}
      />
    </TestIntlProvider>,
  );
}

function rowOf(email: string) {
  return within(screen.getByRole("row", { name: new RegExp(email) }));
}

describe("the people module in a page of the users table", () => {
  it("shows its column for the people of the page", async () => {
    renderSecondPage();

    expect(screen.getByText("51–52 of 52")).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: "Contact" }),
    ).toBeInTheDocument();
    expect(
      await rowOf("ann@example.com").findByRole("link", {
        name: "Write to Ann",
      }),
    ).toHaveAttribute("href", "mailto:ann@example.com");
    expect(
      await rowOf("bob@example.com").findByRole("link", {
        name: "Write to Bob",
      }),
    ).toHaveAttribute("href", "mailto:bob@example.com");
  });

  it("gives its column no sort button, while the Email column has one", () => {
    renderSecondPage();

    const contact = screen.getByRole("columnheader", { name: "Contact" });
    const email = screen.getByRole("columnheader", { name: "Email" });
    expect(within(contact).queryByRole("button")).not.toBeInTheDocument();
    expect(within(email).getByRole("button")).toBeInTheDocument();
  });

  it("shows its row action with the person of the row", async () => {
    renderSecondPage();

    expect(
      await rowOf("ann@example.com").findByRole("button", {
        name: "Add a note",
      }),
    ).toHaveValue("u-51");
    expect(
      await rowOf("bob@example.com").findByRole("button", {
        name: "Add a note",
      }),
    ).toHaveValue("u-52");
  });
});
