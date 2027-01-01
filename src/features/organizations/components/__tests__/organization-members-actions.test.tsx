import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import organizationsEn from "../../i18n/en.json";
import { OLDEST_FIRST, onlyPage } from "./members-page-fixture";

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../../services/commands/resend-invitation-command", () => ({
  resendInvitationCommand: vi.fn(),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { organization: {} },
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { OrganizationMembers } from "../organization-members";

function showMembers(actions: ReactNode) {
  return render(
    <TestIntlProvider
      locale="en"
      messages={{ ...coreEn, organizations: organizationsEn }}
    >
      <TimezoneProvider timezone="UTC">
        <OrganizationMembers
          organizationName="Acme"
          currentUserId="u-1"
          currentRole="member"
          result={onlyPage([])}
          filters={OLDEST_FIRST}
          invitations={[]}
          inviteRoles={[]}
          actions={actions}
        />
      </TimezoneProvider>
    </TestIntlProvider>,
  );
}

describe("the actions of the list of members", () => {
  it("are next to the title of the list", () => {
    showMembers(<button type="button">Report</button>);

    expect(
      screen.getByRole("heading", { level: 2, name: "Members" }).parentElement,
    ).toContainElement(screen.getByRole("button", { name: "Report" }));
  });

  it("can be missing", () => {
    const { container } = showMembers(null);

    expect(
      container.querySelector('header[data-slot="page-header"]')?.textContent,
    ).toContain("Acme");
    expect(screen.queryByRole("button", { name: "Report" })).toBeNull();
  });
});
