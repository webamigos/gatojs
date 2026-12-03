import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import plMessages from "@/app/messages/pl.json";

const { mockGetOrgContext, mockGetCurrentUserWithImpersonation } = vi.hoisted(
  () => {
    process.env.TZ = "Asia/Tokyo";
    return {
      mockGetOrgContext: vi.fn(),
      mockGetCurrentUserWithImpersonation: vi.fn(),
    };
  },
);

vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getCurrentUserWithImpersonation: mockGetCurrentUserWithImpersonation,
}));
vi.mock("@/shared/lib/auth/org-context", async () => {
  class NoOrganizationError extends Error {}
  return { NoOrganizationError, getOrgContext: mockGetOrgContext };
});
vi.mock("@/shared/components/app-sidebar", () => ({
  SidebarProvider: ({ children }: { children: React.ReactNode }) => children,
  MobileHeader: () => null,
  AppSidebar: () => <nav>sidebar</nav>,
}));
vi.mock("@/features/users/components/impersonation-banner", () => ({
  ImpersonationBanner: () => null,
}));
vi.mock("@/features/users/services/commands/impersonation-commands", () => ({
  logImpersonationStopCommand: vi.fn(),
}));
vi.mock("@/features/organizations/components/org-switcher", () => ({
  OrgSwitcher: () => <div>switcher</div>,
}));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));
vi.mock(
  "@/features/organizations/services/queries/switchable-organizations-query",
  () => ({
    getSwitchableOrganizationsQuery: vi.fn(async () => [
      { id: "org-1", name: "Pierwsza", isMember: true },
    ]),
  }),
);

import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import AppLayout from "../layout";

function ZoneProbe() {
  return <span data-testid="zone">{useTimezone()}</span>;
}

function contextIn(timezone: string) {
  return {
    userId: "u1",
    organizationId: "org-1",
    orgRole: "member",
    userRole: "user",
    serviceMode: false,
    timezone,
  };
}

async function renderLayoutIn(timezone: string) {
  mockGetOrgContext.mockResolvedValue(contextIn(timezone));
  const layout = await AppLayout({
    children: <ZoneProbe />,
    params: Promise.resolve({ locale: "pl" }),
  });
  return render(
    <NextIntlClientProvider locale="pl" messages={plMessages}>
      {layout}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  mockGetCurrentUserWithImpersonation.mockResolvedValue({
    user: { id: "u1", name: "Jan", email: "jan@firma.pl" },
    impersonatedBy: null,
  });
});

describe("(app) layout timezone", () => {
  it("provides the organization's effective timezone Europe/Warsaw to page content", async () => {
    await renderLayoutIn("Europe/Warsaw");

    expect(screen.getByTestId("zone")).toHaveTextContent("Europe/Warsaw");
  });

  it("provides America/New_York for an organization in New York", async () => {
    await renderLayoutIn("America/New_York");

    expect(screen.getByTestId("zone")).toHaveTextContent("America/New_York");
  });
});
