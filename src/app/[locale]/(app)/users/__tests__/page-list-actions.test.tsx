import { cloneElement, isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { moduleSlots, mockRequireModuleAccess } = vi.hoisted(() => ({
  moduleSlots: [] as Record<string, unknown>[],
  mockRequireModuleAccess: vi.fn(),
}));

vi.mock("next-intl/server", () => ({ setRequestLocale: vi.fn() }));
vi.mock("@/env", () => ({
  env: { ADMIN_IMPERSONATION: false, MULTI_ORG: false },
}));
vi.mock("@/modules.generated", () => ({ moduleSlots }));
vi.mock("@/modules.data.generated", async () => ({
  modules: [
    ...(await import("@/test/fixtures/organization-roles")).coreModulesUnder(
      {},
    ),
    { key: "reports", nav: [], routePrefixes: [] },
  ],
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: mockRequireModuleAccess,
}));
vi.mock("@/features/users/services/queries/user-account-queries", () => ({
  listUserAccountsQuery: async () => ({ items: [] }),
}));
vi.mock(
  "@/features/organizations/services/queries/organization-queries",
  () => ({
    listOrganizationMembersQuery: async () => ({
      organizationName: "Org",
      currentUserId: "u1",
      currentRole: "owner",
      members: { items: [] },
      invitations: [],
      inviteRoles: [],
    }),
  }),
);
vi.mock("@/features/users/components/users-manager", () => ({
  UsersManager: ({ actions }: { actions?: ReactNode }) => (
    <section aria-label="all accounts">{actions}</section>
  ),
}));
vi.mock("@/features/organizations/components/organization-members", () => ({
  OrganizationMembers: ({ actions }: { actions?: ReactNode }) => (
    <section aria-label="members">{actions}</section>
  ),
}));

import { Slot } from "@/shared/components/slot";
import UsersPage from "../page";

function ReportButton({ list }: { list: string }) {
  return <button type="button">Report of {list}</button>;
}

function contribute(roles?: readonly string[]) {
  moduleSlots.splice(0, moduleSlots.length, {
    slot: "app.list.actions",
    id: "reports.button",
    priority: 10,
    roles,
    component: async () => ({ default: ReportButton }),
    module: "reports",
    kind: "server",
  });
}

async function resolveSlots(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) {
    return Promise.all(node.map((child: ReactNode) => resolveSlots(child)));
  }
  if (!isValidElement<{ children?: ReactNode; actions?: ReactNode }>(node)) {
    return node;
  }
  if (node.type === Slot) {
    return resolveSlots(await Slot(node.props as Parameters<typeof Slot>[0]));
  }
  const { children, actions } = node.props;
  const withActions =
    actions === undefined
      ? node
      : cloneElement(node, { actions: await resolveSlots(actions) });
  return children === undefined
    ? withActions
    : cloneElement(withActions, undefined, await resolveSlots(children));
}

async function openPage() {
  const page = await UsersPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve({}),
  });
  const tree = await resolveSlots(page);
  return render(<>{tree}</>);
}

function signInAs(change: { orgRole?: string; userRole?: string } = {}) {
  mockRequireModuleAccess.mockResolvedValue({
    userId: "u1",
    organizationId: "org-1",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "UTC",
    ...change,
  });
}

beforeEach(() => {
  contribute();
  signInAs();
});

describe("the buttons of the list of members", () => {
  it("are given to the members and know the list", async () => {
    await openPage();

    expect(screen.getByRole("region", { name: "members" })).toContainElement(
      screen.getByRole("button", { name: "Report of organizations.members" }),
    );
  });

  it("are chosen by the role of the person", async () => {
    contribute(["owner"]);
    signInAs({ orgRole: "member" });

    await openPage();

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("are missing without an error when no module adds one", async () => {
    moduleSlots.length = 0;

    await openPage();

    expect(screen.getByRole("region", { name: "members" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the list of all accounts", () => {
  it.each(["admin", "superadmin"])(
    "has no buttons of a list for a global %s",
    async (userRole) => {
      signInAs({ userRole });

      await openPage();

      expect(
        screen.getByRole("region", { name: "all accounts" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );
});
