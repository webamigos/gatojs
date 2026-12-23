import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    organization: { findFirst: vi.fn(), create: vi.fn() },
    invitation: { findFirst: vi.fn(), update: vi.fn() },
    member: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const projectLocales = vi.hoisted(() => ({
  defaultLocale: "pl" as "pl" | "en",
}));

const organizationsNamespace = vi.hoisted(() => ({
  state: { kind: "real" } as
    | { kind: "real" }
    | { kind: "absent" }
    | { kind: "replaced"; messages: unknown },
}));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/server-registry.generated", async () => {
  const registry = (await import("@/test/message-registry")).messageRegistry();
  const withOrganizationsNamespace = (
    loaders: (typeof registry.moduleMessages)["pl"],
  ) => {
    const { state } = organizationsNamespace;
    if (state.kind === "real") {
      return loaders;
    }
    if (state.kind === "absent") {
      return loaders.filter(({ key }) => key !== "organizations");
    }
    return loaders.map((loader) =>
      loader.key === "organizations"
        ? { key: loader.key, load: async () => state.messages }
        : loader,
    );
  };
  return {
    ...registry,
    moduleMessages: {
      get pl() {
        return withOrganizationsNamespace(registry.moduleMessages.pl);
      },
      get en() {
        return withOrganizationsNamespace(registry.moduleMessages.en);
      },
    },
    gatoConfig: {},
    auditSinks: [],
    moduleEvents: [],
    moduleSubscribers: [],
  };
});
vi.mock("@/i18n/locales.generated", () => ({
  locales: ["pl", "en"],
  get defaultLocale() {
    return projectLocales.defaultLocale;
  },
}));

import {
  applySignupMembership,
  resolveSignupMembership,
} from "../signup-membership";

async function seedOrg(name: string) {
  const org = { id: `org-${name.toLowerCase()}`, name };
  mockPrisma.organization.findFirst.mockResolvedValue(org);
  return org;
}

describe("resolveSignupMembership", () => {
  beforeEach(() => {
    projectLocales.defaultLocale = "pl";
    organizationsNamespace.state = { kind: "real" };
    mockPrisma.organization.findFirst.mockResolvedValue(null);
    mockPrisma.invitation.findFirst.mockResolvedValue(null);
  });

  it("MULTI_ORG=false bez organizacji → błąd konfiguracji", async () => {
    await expect(
      resolveSignupMembership({
        multiOrg: false,
        invitationId: null,
        userName: "Ala",
      }),
    ).rejects.toMatchObject({
      status: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
      body: {
        code: "APP_NOT_CONFIGURED",
        message: "The app is not configured: run npm run admin:create",
      },
    });
  });

  it("MULTI_ORG=false dołącza do jedynej organizacji jako member", async () => {
    const org = await seedOrg("Firma");
    expect(
      await resolveSignupMembership({
        multiOrg: false,
        invitationId: null,
        userName: "Ala",
      }),
    ).toEqual({ action: "join", organizationId: org.id, role: "member" });
    expect(mockPrisma.organization.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: "asc" } }),
    );
  });

  it("MULTI_ORG=true bez zaproszenia tworzy organizację jako owner", async () => {
    expect(
      await resolveSignupMembership({
        multiOrg: true,
        invitationId: null,
        userName: "Ala",
      }),
    ).toEqual({
      action: "create",
      organizationName: "Ala — organizacja",
      role: "owner",
    });
    expect(mockPrisma.organization.findFirst).not.toHaveBeenCalled();
  });

  it("MULTI_ORG=true names the new organization from the English message when the default locale is en", async () => {
    projectLocales.defaultLocale = "en";

    expect(
      await resolveSignupMembership({
        multiOrg: true,
        invitationId: null,
        userName: "Ann",
      }),
    ).toEqual({
      action: "create",
      organizationName: "Ann's organization",
      role: "owner",
    });
  });

  it("MULTI_ORG=true names the new organization from the Polish message when the default locale is pl", async () => {
    expect(
      await resolveSignupMembership({
        multiOrg: true,
        invitationId: null,
        userName: "Ann",
      }),
    ).toMatchObject({ organizationName: "Ann — organizacja" });
  });

  it("MULTI_ORG=true keeps message syntax in the user name as plain text", async () => {
    projectLocales.defaultLocale = "en";

    expect(
      await resolveSignupMembership({
        multiOrg: true,
        invitationId: null,
        userName: "Ann {name} '#",
      }),
    ).toMatchObject({ organizationName: "Ann {name} '#'s organization" });
  });

  it.each([
    ["the organizations namespace is missing", { kind: "absent" }],
    [
      "the organizations namespace has no default-organization-name key",
      { kind: "replaced", messages: { other: "x" } },
    ],
    [
      "the organizations namespace is null",
      { kind: "replaced", messages: null },
    ],
    [
      "default-organization-name is not a string",
      {
        kind: "replaced",
        messages: { "default-organization-name": { nested: "{name}" } },
      },
    ],
  ] as const)(
    "MULTI_ORG=true rejects sign-up with a missing message error when %s",
    async (_case, state) => {
      organizationsNamespace.state = state;

      await expect(
        resolveSignupMembership({
          multiOrg: true,
          invitationId: null,
          userName: "Ala",
        }),
      ).rejects.toThrow(
        "Missing message organizations.default-organization-name (pl)",
      );
    },
  );

  it.each([true, false])(
    "zaproszenie (MULTI_ORG=%s) → join organizacji zaproszenia z rolą z zaproszenia",
    async (multiOrg) => {
      mockPrisma.invitation.findFirst.mockResolvedValue({
        id: testId("inv-1"),
        organizationId: "org-invited",
        role: "admin",
      });

      expect(
        await resolveSignupMembership({
          multiOrg,
          invitationId: testId("inv-1"),
          userName: "Ala",
          email: "Ala@Example.com",
        }),
      ).toEqual({
        action: "join",
        organizationId: "org-invited",
        role: "admin",
        invitationId: testId("inv-1"),
      });

      const { where } = mockPrisma.invitation.findFirst.mock.calls[0][0];
      expect(where).toMatchObject({
        id: testId("inv-1"),
        email: { equals: "Ala@Example.com", mode: "insensitive" },
        status: "pending",
      });
      expect(where.expiresAt.gt).toBeInstanceOf(Date);
    },
  );

  it("asks for every invitation field the membership is made of", async () => {
    const stored: Record<string, unknown> = {
      id: testId("inv-1"),
      organizationId: "org-invited",
      role: "admin",
    };
    mockPrisma.invitation.findFirst.mockImplementation(
      async ({ select }: { select: Record<string, boolean> }) =>
        Object.fromEntries(
          Object.entries(stored).filter(([field]) => select[field]),
        ),
    );

    expect(
      await resolveSignupMembership({
        multiOrg: true,
        invitationId: testId("inv-1"),
        userName: "Ala",
        email: "ala@example.com",
      }),
    ).toEqual({
      action: "join",
      organizationId: "org-invited",
      role: "admin",
      invitationId: testId("inv-1"),
    });
  });

  it("nieznana rola w zaproszeniu → member", async () => {
    mockPrisma.invitation.findFirst.mockResolvedValue({
      id: testId("inv-1"),
      organizationId: "org-invited",
      role: "superuser",
    });

    expect(
      await resolveSignupMembership({
        multiOrg: true,
        invitationId: testId("inv-1"),
        userName: "Ala",
        email: "ala@example.com",
      }),
    ).toMatchObject({ action: "join", role: "member" });
  });

  it("nieważne zaproszenie → odrzuca rejestrację", async () => {
    await expect(
      resolveSignupMembership({
        multiOrg: true,
        invitationId: testId("inv-x"),
        userName: "Ala",
        email: "ala@example.com",
      }),
    ).rejects.toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: {
        code: "INVITATION_INVALID",
        message: "The invitation is invalid or has expired",
      },
    });
  });

  it("zaproszenie bez emaila → odrzuca bez zapytania do bazy", async () => {
    await expect(
      resolveSignupMembership({
        multiOrg: true,
        invitationId: testId("inv-1"),
        userName: "Ala",
      }),
    ).rejects.toMatchObject({
      status: "FORBIDDEN",
      statusCode: 403,
      body: {
        code: "INVITATION_INVALID",
        message: "The invitation is invalid or has expired",
      },
    });
    expect(mockPrisma.invitation.findFirst).not.toHaveBeenCalled();
  });
});

describe("applySignupMembership", () => {
  beforeEach(() => {
    mockPrisma.$transaction.mockImplementation(async (ops: unknown[]) => ops);
    mockPrisma.member.create.mockImplementation((args: unknown) => ({
      id: "mem-joined",
      op: "member.create",
      args,
    }));
    mockPrisma.invitation.update.mockImplementation((args: unknown) => ({
      id: testId("inv-1"),
      op: "invitation.update",
      args,
    }));
    mockPrisma.organization.create.mockResolvedValue({
      id: "org-new",
      slug: "ala-organizacja-abcd1234",
    });
  });

  it("create returns the id of the new organization and no member id", async () => {
    await expect(
      applySignupMembership("user-1", {
        action: "create",
        organizationName: "Ala — organizacja",
        role: "owner",
      }),
    ).resolves.toStrictEqual({ organizationId: "org-new", memberId: null });
  });

  it("join with an invitation returns the organization of the membership and the joined member id", async () => {
    await expect(
      applySignupMembership("user-1", {
        action: "join",
        organizationId: "org-invited",
        role: "admin",
        invitationId: testId("inv-1"),
      }),
    ).resolves.toStrictEqual({
      organizationId: "org-invited",
      memberId: "mem-joined",
    });
  });

  it("join without an invitation returns the organization of the membership and the joined member id", async () => {
    await expect(
      applySignupMembership("user-1", {
        action: "join",
        organizationId: "org-only",
        role: "member",
      }),
    ).resolves.toStrictEqual({
      organizationId: "org-only",
      memberId: "mem-joined",
    });
  });

  it("a failing create rejects instead of returning an organization", async () => {
    mockPrisma.organization.create.mockRejectedValue(new Error("db down"));

    await expect(
      applySignupMembership("user-1", {
        action: "create",
        organizationName: "Ala — organizacja",
        role: "owner",
      }),
    ).rejects.toThrow("db down");
  });

  it("join z zaproszeniem dodaje członka i oznacza zaproszenie jako przyjęte", async () => {
    await applySignupMembership("user-1", {
      action: "join",
      organizationId: "org-1",
      role: "admin",
      invitationId: testId("inv-1"),
    });

    expect(mockPrisma.member.create).toHaveBeenCalledWith({
      data: { organizationId: "org-1", userId: "user-1", role: "admin" },
    });
    expect(mockPrisma.invitation.update).toHaveBeenCalledWith({
      where: {
        id: testId("inv-1"),
        organizationId: "org-1",
        status: "pending",
      },
      data: { status: "accepted" },
    });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("join bez zaproszenia nie dotyka zaproszeń", async () => {
    await applySignupMembership("user-1", {
      action: "join",
      organizationId: "org-1",
      role: "member",
    });

    expect(mockPrisma.member.create).toHaveBeenCalledWith({
      data: { organizationId: "org-1", userId: "user-1", role: "member" },
    });
    expect(mockPrisma.invitation.update).not.toHaveBeenCalled();
  });

  it("create zakłada organizację z użytkownikiem jako owner", async () => {
    await applySignupMembership("user-1", {
      action: "create",
      organizationName: "Ala — organizacja",
      role: "owner",
    });

    const { data } = mockPrisma.organization.create.mock.calls[0][0];
    expect(data.name).toBe("Ala — organizacja");
    expect(data.slug).toMatch(/^ala-organizacja-[a-z0-9]{8}$/);
    expect(data.members).toEqual({
      create: { userId: "user-1", role: "owner" },
    });
  });
});
