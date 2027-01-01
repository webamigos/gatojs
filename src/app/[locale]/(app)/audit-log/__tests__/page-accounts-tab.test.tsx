import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import auditLogsEn from "@/features/audit-logs/i18n/en.json";
import auditLogsPl from "@/features/audit-logs/i18n/pl.json";

const {
  currentSession,
  currentLocale,
  currentSearch,
  mockPrisma,
  stableRouter,
} = vi.hoisted(() => ({
  currentSession: { value: null as unknown },
  currentLocale: { value: "en" as "en" | "pl" },
  currentSearch: { value: "" },
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  mockPrisma: {
    member: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn() },
    auditLog: { findMany: vi.fn(), count: vi.fn() },
    accountAuditLog: { findMany: vi.fn(), count: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    setRequestLocale: vi.fn(),
    getLocale: vi.fn(async () => currentLocale.value),
    getTranslations: vi.fn(
      async (scope: "audit-logs" | { namespace: "audit-logs" }) =>
        createTranslator({
          locale: currentLocale.value,
          messages: {
            "audit-logs":
              currentLocale.value === "en" ? auditLogsEn : auditLogsPl,
          },
          namespace: typeof scope === "string" ? scope : scope.namespace,
        }),
    ),
  };
});
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  }),
  useRouter: () => stableRouter,
  Link: ({
    href,
    children,
    ...props
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));
vi.mock("@/shared/lib/auth/request-auth", () => ({
  requestAuthGeneration: () => Symbol(),
  rememberRequestOrganization: vi.fn(),
  readAuthoritativeSession: vi.fn(async () => currentSession.value),
}));
vi.mock("@/modules.client.generated", async () => ({
  clientModules: [(await import("@/features/audit-logs/module")).default],
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));

import AuditLogPage from "../page";

const VIEWER_ID = "01a27925-0900-7000-8000-000000000001";
const ORG_ID = "01a27925-0900-7000-8000-0000000000a1";
const ANN = { id: "01a27925-0900-7000-8000-000000000002", name: "Ann" };
const BOB = { id: "01a27925-0900-7000-8000-000000000003", name: "Bob" };

const ACCOUNT_RECORDS = [
  {
    id: "01a27925-0900-7000-8000-00000000000b",
    createdAt: new Date("2026-12-17T11:00:00Z"),
    action: "user.role_changed",
    subjectUserId: BOB.id,
    subject: BOB,
    actorUserId: ANN.id,
    actor: ANN,
    impersonatedBy: null,
    oldData: { role: "user" },
    newData: { role: "admin" },
    channel: "WEB",
  },
  {
    id: "01a27925-0900-7000-8000-00000000000a",
    createdAt: new Date("2026-12-17T10:00:00Z"),
    action: "account.profile_updated",
    subjectUserId: ANN.id,
    subject: ANN,
    actorUserId: ANN.id,
    actor: ANN,
    impersonatedBy: null,
    oldData: null,
    newData: { fields: ["name"] },
    channel: "WEB",
  },
];

const ORGANIZATION_RECORD = {
  id: "01a27925-0900-7000-8000-00000000000c",
  createdAt: new Date("2026-12-17T09:00:00Z"),
  action: "member.invited",
  entityType: "member",
  entityId: "m-1",
  user: { ...ANN, email: "ann@a.example" },
  oldData: null,
  newData: null,
  channel: "WEB",
  serviceMode: false,
  impersonatedBy: null,
};

function signIn(input: {
  role: string;
  memberRole: string | null;
  organizationId?: string | null;
  timezone?: string | null;
}) {
  const { role, memberRole, organizationId = ORG_ID, timezone = null } = input;
  currentSession.value = {
    user: { id: VIEWER_ID, role },
    session: { id: "session-1", activeOrganizationId: organizationId },
  };
  mockPrisma.member.findFirst.mockResolvedValue(
    memberRole === null
      ? null
      : { role: memberRole, organization: { timezone } },
  );
  mockPrisma.organization.findUnique.mockResolvedValue({ timezone });
}

async function openPage(search = "") {
  currentSearch.value = search;
  return AuditLogPage({
    params: Promise.resolve({ locale: currentLocale.value }),
    searchParams: Promise.resolve(
      Object.fromEntries(new URLSearchParams(search)),
    ),
  });
}

async function renderPage(search = "") {
  const page = await openPage(search);
  const messages =
    currentLocale.value === "en"
      ? { ...coreEn, "audit-logs": auditLogsEn }
      : { ...corePl, "audit-logs": auditLogsPl };
  return render(
    <TestIntlProvider locale={currentLocale.value} messages={messages}>
      {page}
    </TestIntlProvider>,
  );
}

function expectNoAccountRead() {
  expect(mockPrisma.accountAuditLog.findMany).not.toHaveBeenCalled();
  expect(mockPrisma.accountAuditLog.count).not.toHaveBeenCalled();
}

function expectOrganizationView() {
  const rows = screen.getAllByRole("row");
  expect(rows).toHaveLength(2);
  expect(rows[1]).toHaveTextContent("Member invited");
  expect(
    screen.getByText("History of changes in the organization."),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(
      "Changes to user accounts across the app. Visible to global administrators.",
    ),
  ).toBeNull();
}

beforeEach(() => {
  currentLocale.value = "en";
  currentSession.value = null;
  mockPrisma.member.findFirst.mockResolvedValue(null);
  mockPrisma.organization.findUnique.mockResolvedValue({ timezone: null });
  mockPrisma.auditLog.findMany.mockResolvedValue([ORGANIZATION_RECORD]);
  mockPrisma.auditLog.count.mockResolvedValue(1);
  mockPrisma.accountAuditLog.findMany.mockResolvedValue(ACCOUNT_RECORDS);
  mockPrisma.accountAuditLog.count.mockResolvedValue(2);
  mockPrisma.user.findMany.mockResolvedValue([]);
});

describe("/audit-log for a global admin", () => {
  it.each([
    [
      "en",
      "Global role changed",
      "Profile updated",
      "Changes to user accounts across the app. Visible to global administrators.",
    ],
    [
      "pl",
      "Zmieniono rolę globalną",
      "Zaktualizowano profil",
      "Zmiany kont użytkowników w całej aplikacji. Widoczne dla administratorów globalnych.",
    ],
  ] as const)(
    "shows the account rows on the accounts tab in %s: %s, then %s",
    async (locale, first, second, description) => {
      currentLocale.value = locale;
      signIn({ role: "admin", memberRole: "member" });

      await renderPage("tab=accounts");

      const rows = screen.getAllByRole("row");
      expect(rows).toHaveLength(3);
      expect(rows[1]).toHaveTextContent(first);
      expect(rows[2]).toHaveTextContent(second);
      expect(screen.getByText(description)).toBeInTheDocument();
    },
  );

  it("shows the account rows to a superadmin in service mode", async () => {
    signIn({ role: "superadmin", memberRole: null });

    await renderPage("tab=accounts");

    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent("Global role changed");
    expect(rows[2]).toHaveTextContent("Profile updated");
  });

  it("marks the accounts tab as current", async () => {
    signIn({ role: "admin", memberRole: "member" });

    await renderPage("tab=accounts");

    expect(screen.getByRole("link", { name: "Accounts" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it.each([[""], ["tab=organization"], ["tab=members"]])(
    "opens the organization view with both tabs for the address ?%s",
    async (search) => {
      signIn({ role: "admin", memberRole: "member" });

      await renderPage(search);

      expectOrganizationView();
      expect(
        screen.getByRole("link", { name: "Organization" }),
      ).toHaveAttribute("aria-current", "page");
      expect(screen.getByRole("link", { name: "Accounts" })).toHaveAttribute(
        "href",
        "/audit-log?tab=accounts",
      );
      expectNoAccountRead();
    },
  );

  it.each([[""], ["tab=accounts"]])(
    "without an active organization is redirected from ?%s to /no-organization",
    async (search) => {
      signIn({ role: "admin", memberRole: null, organizationId: null });

      await expect(openPage(search)).rejects.toThrow(
        "NEXT_REDIRECT /no-organization",
      );
      expectNoAccountRead();
    },
  );
});

describe("/audit-log for everyone else", () => {
  it.each([
    ["owner", ""],
    ["owner", "tab=accounts"],
    ["admin", "tab=accounts"],
  ])(
    "an organization %s at ?%s gets the organization view without tabs",
    async (memberRole, search) => {
      signIn({ role: "user", memberRole });

      await renderPage(search);

      expectOrganizationView();
      expect(screen.queryByRole("link", { name: "Accounts" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Organization" })).toBeNull();
      expectNoAccountRead();
    },
  );

  it("a plain organization member still gets the not found page", async () => {
    signIn({ role: "user", memberRole: "member" });

    await expect(openPage("tab=accounts")).rejects.toThrow("NEXT_NOT_FOUND");
    expectNoAccountRead();
  });

  it("without a session is redirected to /sign-in", async () => {
    await expect(openPage("tab=accounts")).rejects.toThrow(
      "NEXT_REDIRECT /sign-in",
    );
    expectNoAccountRead();
  });
});

describe("/audit-log day filters", () => {
  const WARSAW_DAY = {
    gte: new Date("2026-12-17T23:00:00.000Z"),
    lt: new Date("2026-12-18T23:00:00.000Z"),
  };

  beforeEach(() => {
    vi.stubEnv("TZ", "UTC");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("the accounts tab reads the day of the active organization's timezone and shows it in the fields", async () => {
    signIn({
      role: "admin",
      memberRole: "member",
      timezone: "Europe/Warsaw",
    });

    await renderPage("tab=accounts&from=2026-12-18&to=2026-12-18");

    const day = { where: { createdAt: WARSAW_DAY } };
    expect(
      mockPrisma.accountAuditLog.findMany.mock.lastCall?.[0],
    ).toMatchObject(day);
    expect(mockPrisma.accountAuditLog.count.mock.lastCall?.[0]).toMatchObject(
      day,
    );
    expect(screen.getByLabelText("From")).toHaveValue("12/18/2026");
    expect(screen.getByLabelText("To")).toHaveValue("12/18/2026");
  });

  it("the accounts tab in service mode uses the timezone of the entered organization", async () => {
    signIn({ role: "superadmin", memberRole: null });
    mockPrisma.organization.findUnique.mockResolvedValue({
      timezone: "America/Los_Angeles",
    });

    await renderPage("tab=accounts&from=2026-12-18&to=2026-12-18");

    expect(
      mockPrisma.accountAuditLog.findMany.mock.lastCall?.[0],
    ).toMatchObject({
      where: {
        createdAt: {
          gte: new Date("2026-12-18T08:00:00.000Z"),
          lt: new Date("2026-12-19T08:00:00.000Z"),
        },
      },
    });
  });

  it("the organization tab reads the same day and shows it in the fields", async () => {
    signIn({ role: "user", memberRole: "owner", timezone: "Europe/Warsaw" });

    await renderPage("from=2026-12-18&to=2026-12-18");

    const day = { where: { organizationId: ORG_ID, createdAt: WARSAW_DAY } };
    expect(mockPrisma.auditLog.findMany.mock.lastCall?.[0]).toMatchObject(day);
    expect(mockPrisma.auditLog.count.mock.lastCall?.[0]).toMatchObject(day);
    expect(screen.getByLabelText("From")).toHaveValue("12/18/2026");
    expect(screen.getByLabelText("To")).toHaveValue("12/18/2026");
  });

  describe("with the first day after the last one", () => {
    const NOTHING_BETWEEN = {
      gte: new Date("2026-03-30T22:00:00.000Z"),
      lt: new Date("2026-03-01T23:00:00.000Z"),
    };

    function expectEmptyListWithTheReason() {
      expect(screen.getByText("No entries")).toBeInTheDocument();
      expect(screen.queryByRole("table")).toBeNull();
      expect(screen.getByLabelText("From")).toHaveValue("03/31/2026");
      expect(screen.getByLabelText("To")).toHaveValue("03/01/2026");
      expect(
        screen.getByText("The first day is after the last one"),
      ).toBeInTheDocument();
      expect(stableRouter.push).not.toHaveBeenCalled();
    }

    it("the accounts tab reads that range, is empty and says why", async () => {
      signIn({
        role: "admin",
        memberRole: "member",
        timezone: "Europe/Warsaw",
      });
      mockPrisma.accountAuditLog.findMany.mockResolvedValue([]);
      mockPrisma.accountAuditLog.count.mockResolvedValue(0);

      await renderPage("tab=accounts&from=2026-03-31&to=2026-03-01");

      expect(mockPrisma.accountAuditLog.count.mock.lastCall?.[0]).toMatchObject(
        { where: { createdAt: NOTHING_BETWEEN } },
      );
      expectEmptyListWithTheReason();
    });

    it("the organization tab reads that range, is empty and says why", async () => {
      signIn({ role: "user", memberRole: "owner", timezone: "Europe/Warsaw" });
      mockPrisma.auditLog.findMany.mockResolvedValue([]);
      mockPrisma.auditLog.count.mockResolvedValue(0);

      await renderPage("from=2026-03-31&to=2026-03-01");

      expect(mockPrisma.auditLog.count.mock.lastCall?.[0]).toMatchObject({
        where: { organizationId: ORG_ID, createdAt: NOTHING_BETWEEN },
      });
      expectEmptyListWithTheReason();
    });
  });
});
