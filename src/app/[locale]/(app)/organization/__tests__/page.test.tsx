import { cloneElement, isValidElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TimezoneOption } from "@/features/organizations/contracts/timezone-options";

const {
  mockRequireModuleAccess,
  mockGetSettings,
  mockNotFound,
  mockEnv,
  moduleSlots,
  shownOptions,
  SERVER_MESSAGES,
} = vi.hoisted(() => ({
  mockRequireModuleAccess: vi.fn(),
  mockGetSettings: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockEnv: { MULTI_ORG: false },
  moduleSlots: [] as Record<string, unknown>[],
  shownOptions: [] as (readonly TimezoneOption[])[],
  SERVER_MESSAGES: {
    "organizations.settings-title": "Organization settings",
    "organizations.settings-description": "Settings of your organization",
  } as Record<string, string>,
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(
    async (scope?: string | { namespace?: string }) => (key: string) => {
      const namespace = typeof scope === "string" ? scope : scope?.namespace;
      const value = SERVER_MESSAGES[`${namespace ?? ""}.${key}`];
      return value ?? `${namespace ?? ""}.${key}`;
    },
  ),
}));
vi.mock("next/navigation", () => ({ notFound: mockNotFound }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: mockRequireModuleAccess,
}));
vi.mock(
  "@/features/organizations/services/queries/organization-settings-query",
  () => ({ getOrganizationSettingsQuery: mockGetSettings }),
);
vi.mock(
  "@/features/organizations/components/organization-timezone-form",
  () => ({
    OrganizationTimezoneForm: (props: {
      timezone: string | null;
      appTimezone: string;
      options: readonly TimezoneOption[];
    }) => {
      shownOptions.push(props.options);
      return (
        <form
          aria-label="timezone form"
          data-timezone={props.timezone ?? "app-default"}
          data-app-timezone={props.appTimezone}
          data-first-option={props.options[0]?.value}
          data-has-warsaw={String(
            props.options.some((option) => option.value === "Europe/Warsaw"),
          )}
        />
      );
    },
  }),
);
vi.mock("@/modules.generated", () => ({ moduleSlots }));
vi.mock("@/modules.client.generated", async () => {
  const { default: organizationsModule } =
    await import("@/features/organizations/module");
  return {
    authClientPlugins: [],
    clientModules: [
      organizationsModule,
      { key: "billing", nav: [], routePrefixes: ["/billing"] },
    ],
    clientModuleSlots: [],
    gatoBranding: {},
  };
});
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { Slot } from "@/shared/components/slot";
import OrganizationSettingsPage from "../page";

const params = Promise.resolve({ locale: "en" });

const OWNER = {
  userId: "u1",
  organizationId: "org-7",
  orgRole: "owner",
  userRole: "user",
  serviceMode: false,
  timezone: "America/New_York",
  impersonatedBy: null,
};

function BillingSettings({ organizationId }: { organizationId: string }) {
  return <section>billing settings of {organizationId}</section>;
}

function setContributions(items: Record<string, unknown>[]) {
  moduleSlots.splice(0, moduleSlots.length, ...items);
}

function billingSection(slot = "organizations.settings.sections") {
  return {
    slot,
    id: "billing.settings-section",
    priority: 10,
    component: () => Promise.resolve({ default: BillingSettings }),
    module: "billing",
    kind: "server",
  };
}

async function resolveSlots(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) {
    return Promise.all(node.map((child: ReactNode) => resolveSlots(child)));
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) {
    return node;
  }
  if (node.type === Slot) {
    return resolveSlots(await Slot(node.props as Parameters<typeof Slot>[0]));
  }
  if (node.props.children === undefined) {
    return node;
  }
  return cloneElement(node, undefined, await resolveSlots(node.props.children));
}

async function renderPage() {
  const tree = await resolveSlots(await OrganizationSettingsPage({ params }));
  return render(<>{tree}</>);
}

function warsawOffsets() {
  return shownOptions.map(
    (options) => options.find(({ value }) => value === "Europe/Warsaw")?.offset,
  );
}

describe("/organization", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    shownOptions.length = 0;
    mockEnv.MULTI_ORG = false;
    setContributions([]);
    mockRequireModuleAccess.mockReset();
    mockRequireModuleAccess.mockResolvedValue(OWNER);
    mockGetSettings.mockReset();
    mockGetSettings.mockResolvedValue({
      organizationId: "org-7",
      timezone: "America/New_York",
      effectiveTimezone: "America/New_York",
      appTimezone: "Europe/Warsaw",
    });
  });

  it("is protected by access to the organizations module", async () => {
    await renderPage();

    expect(mockRequireModuleAccess).toHaveBeenCalledWith("organizations");
  });

  it("a plain member gets not found and the settings are never read", async () => {
    mockRequireModuleAccess.mockResolvedValue({ ...OWNER, orgRole: "member" });

    await expect(OrganizationSettingsPage({ params })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mockGetSettings).not.toHaveBeenCalled();
  });

  it("a plain member gets not found with MULTI_ORG on too", async () => {
    mockEnv.MULTI_ORG = true;
    mockRequireModuleAccess.mockResolvedValue({ ...OWNER, orgRole: "member" });

    await expect(OrganizationSettingsPage({ params })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it("an owner sees the Organization settings heading in the page header", async () => {
    const { container } = await renderPage();

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Organization settings",
    });
    expect(
      container.querySelector('header[data-slot="page-header"]'),
    ).toContainElement(heading);
    expect(
      screen.getByText("Settings of your organization"),
    ).toBeInTheDocument();
  });

  it.each([
    ["an org admin", { orgRole: "admin" }],
    [
      "a global admin who is a plain member",
      { orgRole: "member", userRole: "admin" },
    ],
    [
      "a superadmin in service mode",
      { orgRole: "owner", userRole: "superadmin", serviceMode: true },
    ],
  ])("%s sees the page", async (_label, overrides) => {
    mockRequireModuleAccess.mockResolvedValue({ ...OWNER, ...overrides });

    await renderPage();

    expect(
      screen.getByRole("heading", { level: 1, name: "Organization settings" }),
    ).toBeInTheDocument();
  });

  it("the form gets the stored zone, the app zone and options starting with UTC", async () => {
    await renderPage();

    const form = screen.getByRole("form", { name: "timezone form" });
    expect(form).toHaveAttribute("data-timezone", "America/New_York");
    expect(form).toHaveAttribute("data-app-timezone", "Europe/Warsaw");
    expect(form).toHaveAttribute("data-first-option", "UTC");
    expect(form).toHaveAttribute("data-has-warsaw", "true");
  });

  it("two visits in one half hour give the form the same list of zones", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-05-04T10:00Z") });
    await renderPage();
    vi.setSystemTime(new Date("2026-05-04T10:29:59Z"));
    await renderPage();

    expect(shownOptions).toHaveLength(2);
    expect(shownOptions[1]).toBe(shownOptions[0]);
  });

  it("a visit after the change to summer time shows the new offset", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-03-29T00:59:59Z"),
    });
    await renderPage();
    vi.setSystemTime(new Date("2026-03-29T01:00:00Z"));
    await renderPage();

    expect(warsawOffsets()).toEqual(["UTC+01:00", "UTC+02:00"]);
  });

  it("the form gets null for an organization on the app default", async () => {
    mockGetSettings.mockResolvedValue({
      organizationId: "org-7",
      timezone: null,
      effectiveTimezone: "Europe/Warsaw",
      appTimezone: "Europe/Warsaw",
    });

    await renderPage();

    expect(screen.getByRole("form", { name: "timezone form" })).toHaveAttribute(
      "data-timezone",
      "app-default",
    );
  });

  it("renders a contribution to organizations.settings.sections with the organization id", async () => {
    setContributions([billingSection()]);

    await renderPage();

    expect(screen.getByText("billing settings of org-7")).toBeInTheDocument();
  });

  it("a contribution to another slot is not rendered", async () => {
    setContributions([billingSection("dashboard.sections")]);

    await renderPage();

    expect(
      screen.queryByText("billing settings of org-7"),
    ).not.toBeInTheDocument();
  });

  it("the slot section comes after the timezone form", async () => {
    setContributions([billingSection()]);

    await renderPage();

    const form = screen.getByRole("form", { name: "timezone form" });
    const section = screen.getByText("billing settings of org-7");
    expect(
      form.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
