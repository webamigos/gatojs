import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import enMessages from "@/app/messages/en.json";

const { requestCookies } = vi.hoisted(() => ({
  requestCookies: { all: [] as { name: string; value: string }[] },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => requestCookies.all }),
}));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getCurrentUserWithImpersonation: async () => ({
    user: { id: "u-ann", name: "Ann", email: "ann@acme.example" },
    impersonatedBy: null,
    expiresAt: null,
    impersonationReason: null,
  }),
}));
vi.mock("@/shared/lib/auth/org-context", () => {
  class NoOrganizationError extends Error {
    name = "NoOrganizationError";
  }
  return {
    NoOrganizationError,
    getOrgContext: async () => ({
      userId: "u-ann",
      organizationId: "org-acme",
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      timezone: "Europe/Warsaw",
    }),
  };
});
vi.mock(
  "@/features/organizations/services/queries/switchable-organizations-query",
  () => ({ getSwitchableOrganizationsQuery: async () => [] }),
);
vi.mock("@/shared/components/app-sidebar", () => ({
  SidebarProvider: ({ children }: { children: React.ReactNode }) => children,
  MobileHeader: () => null,
  AppSidebar: () => null,
}));
vi.mock("@/features/users/components/impersonation-banner", () => ({
  ImpersonationBanner: () => null,
}));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));

import { useSavedColumnVisibility } from "@/components/ui/column-visibility-provider";
import AppLayout from "../layout";

function SavedChoice({ of }: { of?: string }) {
  const saved = useSavedColumnVisibility(of);
  return (
    <p data-testid={`saved-${of}`}>{JSON.stringify(saved) ?? "undefined"}</p>
  );
}

async function openPage() {
  const layout = await AppLayout({
    children: (
      <>
        <SavedChoice of="users" />
        <SavedChoice of="members" />
        <SavedChoice />
      </>
    ),
    params: Promise.resolve({ locale: "en" }),
  });
  render(
    <TestIntlProvider locale="en" messages={enMessages}>
      {layout}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  requestCookies.all = [];
});

describe("(app) layout: the saved columns", () => {
  it("gives a page the choice from the cookie of its list, and nothing for another list", async () => {
    requestCookies.all = [
      { name: "NEXT_LOCALE", value: "en" },
      { name: "data-table-columns-users", value: '{"email":false}' },
    ];

    await openPage();

    expect(screen.getByTestId("saved-users")).toHaveTextContent(
      /^\{"email":false\}$/,
    );
    expect(screen.getByTestId("saved-members")).toHaveTextContent(
      /^undefined$/,
    );
    expect(screen.getByTestId("saved-undefined")).toHaveTextContent(
      /^undefined$/,
    );
  });

  it.each([
    ["value", "data-table-columns-users", "{"],
    ["name", "data-table-columns-%E0%A4%A", '{"email":false}'],
  ])(
    "renders the page without a saved choice when the %s of the cookie is broken",
    async (_part, name, value) => {
      requestCookies.all = [{ name, value }];

      await openPage();

      expect(screen.getByTestId("saved-users")).toHaveTextContent(
        /^undefined$/,
      );
    },
  );
});
