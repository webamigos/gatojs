import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import { showOn } from "@/test/screen-width";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import organizationsPl from "../../i18n/pl.json";
import organizationsEn from "../../i18n/en.json";

vi.mock("../../services/commands/resend-invitation-command", () => ({
  resendInvitationCommand: vi.fn(),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    organization: {
      inviteMember: vi.fn(),
      removeMember: vi.fn(),
      cancelInvitation: vi.fn(),
      updateMemberRole: vi.fn(),
    },
  },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { OrganizationMembers } from "../organization-members";
import { OLDEST_FIRST, onlyPage } from "./members-page-fixture";

const MESSAGES = {
  pl: { ...corePl, organizations: organizationsPl },
  en: { ...coreEn, organizations: organizationsEn },
};

const COPY = {
  pl: {
    badge: "Zawieszony",
    hint: "To konto zostało zawieszone przez administratora",
  },
  en: {
    badge: "Suspended",
    hint: "This account is suspended by an administrator",
  },
};

const MEMBERS = [
  {
    memberId: "m-1",
    userId: "user-1",
    name: "Jan Kowalski",
    email: "jan@example.com",
    role: "owner",
    suspended: false,
    assignableRoles: [],
  },
  {
    memberId: "m-2",
    userId: "user-2",
    name: "Anna Nowak",
    email: "anna@example.com",
    role: "member",
    suspended: true,
    banReason: "spam",
    assignableRoles: ["admin", "member"],
  },
];

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

let restoreWidth = () => {};

afterEach(() => {
  restoreWidth();
});

function statusCellOnAWideScreen(email: string): HTMLElement {
  restoreWidth = showOn("desktop");
  const row = screen.getAllByText(email)[0].closest("tr") as HTMLElement;
  return within(row).getAllByRole("cell")[3];
}

function renderMembers(locale: "pl" | "en") {
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <OrganizationMembers
        organizationName="Firma"
        currentUserId="user-1"
        currentRole="owner"
        result={onlyPage(MEMBERS)}
        filters={OLDEST_FIRST}
        invitations={[]}
        inviteRoles={["admin", "member"]}
      />
    </TestIntlProvider>,
  );
}

describe("OrganizationMembers suspended member", () => {
  it.each(["pl", "en"] as const)(
    "shows the suspended badge and hint on the suspended member only in %s",
    async (locale) => {
      const user = userEvent.setup();
      renderMembers(locale);
      const suspended = statusCellOnAWideScreen("anna@example.com");
      const badge = within(suspended).getByText(COPY[locale].badge);
      const activeRow = screen
        .getAllByText("jan@example.com")[0]
        .closest("tr") as HTMLElement;
      expect(within(activeRow).queryByText(COPY[locale].badge)).toBeNull();
      await user.hover(badge);
      expect(await screen.findByText(COPY[locale].hint)).toBeInTheDocument();
    },
  );

  it("never renders the ban reason", async () => {
    const user = userEvent.setup();
    renderMembers("en");
    await user.hover(
      within(statusCellOnAWideScreen("anna@example.com")).getByText(
        "Suspended",
      ),
    );
    await screen.findByText("This account is suspended by an administrator");
    expect(screen.queryByText("spam")).toBeNull();
    expect(screen.queryByText(/spam/)).toBeNull();
  });

  it("renders no suspend, restore or sign-out actions for the member", () => {
    renderMembers("en");
    expect(
      screen.queryByRole("button", {
        name: /Suspend account|Restore access|Sign out everywhere|Account actions/,
      }),
    ).toBeNull();
    expect(within(document.body).queryByText("Account actions")).toBeNull();
  });
});

describe("OrganizationMembers active members", () => {
  it.each(["pl", "en"] as const)(
    "shows no suspended badge when nobody is suspended in %s",
    (locale) => {
      render(
        <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
          <OrganizationMembers
            organizationName="Firma"
            currentUserId="user-1"
            currentRole="owner"
            result={onlyPage(
              MEMBERS.map((member) => ({ ...member, suspended: false })),
            )}
            filters={OLDEST_FIRST}
            invitations={[]}
            inviteRoles={["admin", "member"]}
          />
        </TestIntlProvider>,
      );
      expect(
        within(screen.getByRole("table")).queryByText(COPY[locale].badge),
      ).toBeNull();
    },
  );
});
