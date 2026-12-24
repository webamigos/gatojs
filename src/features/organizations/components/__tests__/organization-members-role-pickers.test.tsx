import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import organizationsPl from "../../i18n/pl.json";
import organizationsEn from "../../i18n/en.json";
import type { OrganizationMemberRow } from "../../contracts/organization-members.types";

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
const OWNER_SELF = row({
  memberId: "m-owner",
  userId: "owner-1",
  email: "owner@acme.test",
  role: "owner",
});

function renderMembers(input: {
  locale?: "en" | "pl";
  currentUserId: string;
  currentRole: string;
  inviteRoles: string[];
  members: OrganizationMemberRow[];
}) {
  const locale = input.locale ?? "en";
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <OrganizationMembers
        organizationName="Acme"
        currentUserId={input.currentUserId}
        currentRole={input.currentRole}
        result={onlyPage(input.members)}
        filters={OLDEST_FIRST}
        invitations={[]}
        inviteRoles={input.inviteRoles}
      />
    </TestIntlProvider>,
  );
}

function rowOf(email: string): HTMLElement {
  const item = screen.getAllByText(email)[0].closest("tr");
  if (!(item instanceof HTMLElement)) {
    throw new Error(`No row for ${email}`);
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

async function optionTexts(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
) {
  await user.click(within(container).getByRole("combobox"));
  const options = await screen.findAllByRole("option");
  return options.map((option) => option.textContent?.trim());
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("OrganizationMembers role pickers under custom roles", () => {
  it("as admin offers Admin, Member and Office admin, in that order, for an invitation", async () => {
    const user = userEvent.setup();
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [ADMIN_SELF],
    });

    expect(await optionTexts(user, inviteForm())).toEqual([
      "Admin",
      "Member",
      "Office admin",
    ]);
  });

  it("as owner offers every custom role for an invitation and never Owner", async () => {
    const user = userEvent.setup();
    renderMembers({
      currentUserId: "owner-1",
      currentRole: "owner",
      inviteRoles: [
        "admin",
        "member",
        "accountant",
        "office-admin",
        "files-admin",
        "trusted-admin",
      ],
      members: [OWNER_SELF],
    });

    const texts = await optionTexts(user, inviteForm());

    expect(texts).toEqual([
      "Admin",
      "Member",
      "Accountant",
      "Office admin",
      "Files admin",
      "Trusted admin",
    ]);
    expect(texts).not.toContain("Owner");
  });

  it("shows a files admin row seen by an admin as text without a select", () => {
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [
        ADMIN_SELF,
        row({
          memberId: "m-files",
          userId: "files-1",
          email: "files@acme.test",
          role: "files-admin",
          assignableRoles: [],
        }),
      ],
    });

    const filesRow = rowOf("files@acme.test");
    expect(within(filesRow).queryByRole("combobox")).toBeNull();
    expect(within(filesRow).getByText("Files admin")).toBeInTheDocument();
  });

  it("offers on a row exactly the row's own list, not the invitation list", async () => {
    const user = userEvent.setup();
    renderMembers({
      currentUserId: "owner-1",
      currentRole: "owner",
      inviteRoles: [
        "admin",
        "member",
        "accountant",
        "office-admin",
        "files-admin",
        "trusted-admin",
      ],
      members: [
        OWNER_SELF,
        row({
          memberId: "m-member",
          userId: "member-1",
          email: "member@acme.test",
          role: "member",
          assignableRoles: ["member", "office-admin"],
        }),
      ],
    });

    expect(await optionTexts(user, rowOf("member@acme.test"))).toEqual([
      "Member",
      "Office admin",
    ]);
  });

  it("shows the role label of a custom role on the select of a changeable row", () => {
    renderMembers({
      currentUserId: "owner-1",
      currentRole: "owner",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [
        OWNER_SELF,
        row({
          memberId: "m-office",
          userId: "office-1",
          email: "office@acme.test",
          role: "office-admin",
          assignableRoles: ["admin", "member", "office-admin"],
        }),
      ],
    });

    const officeRow = rowOf("office@acme.test");
    expect(within(officeRow).getByRole("combobox")).toHaveTextContent(
      "Office admin",
    );
  });

  it("shows a removed role with the fallback text in en", () => {
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [
        ADMIN_SELF,
        row({
          memberId: "m-gone",
          userId: "gone-1",
          email: "gone@acme.test",
          role: "gone",
          assignableRoles: [],
        }),
      ],
    });

    expect(
      within(rowOf("gone@acme.test")).getByText(
        "gone (removed role, acts as Member)",
      ),
    ).toBeInTheDocument();
  });

  it("shows a removed role with the fallback text in pl", () => {
    renderMembers({
      locale: "pl",
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [
        ADMIN_SELF,
        row({
          memberId: "m-gone",
          userId: "gone-1",
          email: "gone@acme.test",
          role: "gone",
          assignableRoles: [],
        }),
      ],
    });

    expect(
      within(rowOf("gone@acme.test")).getByText(
        "gone (usunięta rola, działa jak Członek)",
      ),
    ).toBeInTheDocument();
  });

  it("shows an accountant as Księgowy in pl", () => {
    renderMembers({
      locale: "pl",
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [
        ADMIN_SELF,
        row({
          memberId: "m-accountant",
          userId: "accountant-1",
          email: "accountant@acme.test",
          role: "accountant",
          assignableRoles: [],
        }),
      ],
    });

    expect(
      within(rowOf("accountant@acme.test")).getByText("Księgowy"),
    ).toBeInTheDocument();
  });

  it("changing a member to Office admin sends the member id and the role name", async () => {
    const user = userEvent.setup();
    mockUpdateMemberRole.mockResolvedValue({ data: {}, error: null });
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [
        ADMIN_SELF,
        row({
          memberId: "m-member",
          userId: "member-1",
          email: "member@acme.test",
          role: "member",
          assignableRoles: ["admin", "member", "office-admin"],
        }),
      ],
    });

    await user.click(within(rowOf("member@acme.test")).getByRole("combobox"));
    await user.click(
      await screen.findByRole("option", { name: "Office admin" }),
    );

    await waitFor(() =>
      expect(mockUpdateMemberRole).toHaveBeenCalledWith({
        memberId: "m-member",
        role: "office-admin",
      }),
    );
    expect(mockToastSuccess).toHaveBeenCalledWith("Role changed");
  });

  it("shows You cannot assign this role when the server refuses the change", async () => {
    const user = userEvent.setup();
    mockUpdateMemberRole.mockResolvedValue({
      data: null,
      error: {
        code: "ROLE_NOT_ASSIGNABLE",
        message: "You cannot assign this role",
      },
    });
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [
        ADMIN_SELF,
        row({
          memberId: "m-member",
          userId: "member-1",
          email: "member@acme.test",
          role: "member",
          assignableRoles: ["admin", "member", "office-admin"],
        }),
      ],
    });

    await user.click(within(rowOf("member@acme.test")).getByRole("combobox"));
    await user.click(
      await screen.findByRole("option", { name: "Office admin" }),
    );

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "You cannot assign this role",
      ),
    );
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it("shows Nie możesz nadać tej roli in pl when the server refuses an invitation", async () => {
    const user = userEvent.setup();
    mockInviteMember.mockResolvedValue({
      data: null,
      error: {
        code: "ROLE_NOT_ASSIGNABLE",
        message: "You cannot assign this role",
      },
    });
    renderMembers({
      locale: "pl",
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [ADMIN_SELF],
    });

    await user.type(screen.getByLabelText("Email"), "new@acme.test");
    await user.click(screen.getByText("Wyślij zaproszenie"));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith("Nie możesz nadać tej roli"),
    );
  });

  it("invites with a custom role chosen in the picker", async () => {
    const user = userEvent.setup();
    mockInviteMember.mockResolvedValue({ data: {}, error: null });
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [ADMIN_SELF],
    });

    await user.type(screen.getByLabelText("Email"), "new@acme.test");
    await user.click(within(inviteForm()).getByRole("combobox"));
    await user.click(
      await screen.findByRole("option", { name: "Office admin" }),
    );
    await user.click(screen.getByText("Send invitation"));

    await waitFor(() =>
      expect(mockInviteMember).toHaveBeenCalledWith({
        email: "new@acme.test",
        role: "office-admin",
      }),
    );
  });

  it("hides the invitation form when the invitation list is empty, even for an admin base role", () => {
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: [],
      members: [ADMIN_SELF],
    });

    expect(screen.queryByText("Invite someone")).toBeNull();
    expect(screen.queryByLabelText("Email")).toBeNull();
  });
});

describe("OrganizationMembers remove button and accessible names under custom roles", () => {
  const FILES_ADMIN = row({
    memberId: "m-files",
    userId: "files-1",
    email: "files@acme.test",
    role: "files-admin",
    assignableRoles: [],
  });
  const OWNER_ROW = row({
    memberId: "m-owner",
    userId: "owner-1",
    email: "owner@acme.test",
    role: "owner",
  });
  const ANN_ADMIN = row({
    memberId: "m-ann",
    userId: "ann-1",
    name: "Ann Admin",
    email: "ann@acme.test",
    role: "admin",
    assignableRoles: ["admin", "member", "office-admin"],
  });

  it("as admin shows Remove on a files admin row that the admin may not change", () => {
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [ADMIN_SELF, FILES_ADMIN],
    });

    const filesRow = rowOf("files@acme.test");
    expect(within(filesRow).queryByRole("combobox")).toBeNull();
    expect(within(filesRow).getByText("Files admin")).toBeInTheDocument();
    expect(
      within(filesRow).getByRole("button", { name: /^Remove/ }),
    ).toBeInTheDocument();
  });

  it("as admin shows no Remove on the owner row", () => {
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [ADMIN_SELF, OWNER_ROW, FILES_ADMIN],
    });

    expect(
      within(rowOf("owner@acme.test")).queryByRole("button", {
        name: /^Remove/,
      }),
    ).toBeNull();
  });

  it("as admin shows no Remove on the admin's own row", () => {
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [ADMIN_SELF, FILES_ADMIN],
    });

    expect(
      within(rowOf("admin@acme.test")).queryByRole("button", {
        name: /^Remove/,
      }),
    ).toBeNull();
  });

  it("shows no Remove on any row when the actor may invite nobody", () => {
    renderMembers({
      currentUserId: "admin-1",
      currentRole: "admin",
      inviteRoles: [],
      members: [ADMIN_SELF, FILES_ADMIN],
    });

    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("names the role select of a member row Role of the member's name in en", () => {
    renderMembers({
      currentUserId: "owner-1",
      currentRole: "owner",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [OWNER_SELF, ANN_ADMIN],
    });

    expect(
      within(rowOf("ann@acme.test")).getByRole("combobox", {
        name: "Role of Ann Admin",
      }),
    ).toBeInTheDocument();
  });

  it("names the role select of a member row Rola: the member's name in pl", () => {
    renderMembers({
      locale: "pl",
      currentUserId: "owner-1",
      currentRole: "owner",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [OWNER_SELF, ANN_ADMIN],
    });

    expect(
      within(rowOf("ann@acme.test")).getByRole("combobox", {
        name: "Rola: Ann Admin",
      }),
    ).toBeInTheDocument();
  });

  it("links the invitation Role label to the invitation role select", () => {
    renderMembers({
      currentUserId: "owner-1",
      currentRole: "owner",
      inviteRoles: ["admin", "member", "office-admin"],
      members: [OWNER_SELF, ANN_ADMIN],
    });

    expect(screen.getByLabelText("Role")).toBe(
      within(inviteForm()).getByRole("combobox"),
    );
  });
});

it("a member without a name has a question mark instead of initials", () => {
  renderMembers({
    currentUserId: "owner-1",
    currentRole: "owner",
    inviteRoles: [],
    members: [
      OWNER_SELF,
      row({
        memberId: "m-9",
        userId: "u-9",
        role: "member",
        email: "nameless@acme.test",
        name: "",
      }),
    ],
  });

  expect(
    within(rowOf("nameless@acme.test")).getByText("?"),
  ).toBeInTheDocument();
});
