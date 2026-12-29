// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { FakePrisma, FakeTables } from "@/test/fake-prisma";

const {
  database,
  mockGetOrgContext,
  mockRevalidatePath,
  delivered,
  installedModules,
  mockLogger,
  intlState,
  mockEnv,
} = vi.hoisted(() => ({
  database: {} as { prisma: FakePrisma; tables: Required<FakeTables> },
  mockGetOrgContext: vi.fn(),
  mockRevalidatePath: vi.fn(),
  delivered: [] as unknown[],
  installedModules: [] as ModuleDef[],
  mockLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
  intlState: {
    locale: "en" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com/",
    MULTI_ORG: true,
    MAIL_PROVIDER: undefined as string | undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  get prisma() {
    return database.prisma;
  },
}));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: async () => null,
  isRedisConfigured: () => false,
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: mockLogger,
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/test/fixtures/organization-roles"))
    .ROLES_OF_F_ON_CORE,
}));
vi.mock("@/modules.data.generated", async () => {
  const fixture = await import("@/test/fixtures/organization-roles");
  installedModules.push(
    ...fixture.coreModulesUnder(fixture.ROLES_OF_F_ON_CORE),
  );
  return { modules: installedModules };
});
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  messageNamespaces: ["organizations"],
  projectMessageOverrides: null,
  coreMessages: {
    en: async () => (await import("@/app/messages/en.json")).default,
    pl: async () => (await import("@/app/messages/pl.json")).default,
  },
  moduleMessages: {
    en: [
      {
        key: "organizations",
        load: async () =>
          (await import("@/features/organizations/i18n/en.json")).default,
      },
    ],
    pl: [
      {
        key: "organizations",
        load: async () =>
          (await import("@/features/organizations/i18n/pl.json")).default,
      },
    ],
  },
  moduleSubscribers: [
    {
      module: "probe",
      value: Object.fromEntries(
        ["users.invitation-resent", "users.invited"].map((name) => [
          name,
          {
            id: `probe.${name.replace(".", "-")}`,
            run: (event: unknown) => {
              delivered.push(event);
            },
          },
        ]),
      ),
    },
  ],
}));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import { createFakePrisma } from "@/test/fake-prisma";
import { testId } from "@/test/ids";
import { resendInvitationCommand } from "../resend-invitation-command";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const TOMORROW = new Date("2026-12-24T12:00:00.000Z");
const YESTERDAY = new Date("2026-12-22T12:00:00.000Z");
const IN_48_HOURS = "2026-12-25T12:00:00.000Z";

const ORG_A = testId("org-a");
const ORG_B = testId("org-b");
const OWNER_A = testId("owner-a");
const OWNER_B = testId("owner-b");
const FIRST_INVITER = testId("first-inviter");
const BOB = testId("bob");

const OWNER_CONTEXT = {
  userId: OWNER_A,
  organizationId: ORG_A,
  orgRole: "owner",
  memberRole: "owner",
  userRole: "user",
  serviceMode: false,
  impersonatedBy: null,
  timezone: "UTC",
};
const ADMIN_CONTEXT = {
  ...OWNER_CONTEXT,
  orgRole: "admin",
  memberRole: "admin",
};
const MEMBER_CONTEXT = {
  ...OWNER_CONTEXT,
  orgRole: "member",
  memberRole: "member",
};
const OWNER_B_CONTEXT = {
  ...OWNER_CONTEXT,
  userId: OWNER_B,
  organizationId: ORG_B,
};
const SERVICE_CONTEXT = {
  ...OWNER_CONTEXT,
  userRole: "superadmin",
  serviceMode: true,
};

const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};
const NOT_PENDING = {
  success: false,
  code: "organizations.invitation-not-pending",
  error: "This invitation is no longer pending. Refresh the page.",
};
const LIMITED = {
  success: false,
  code: "organizations.invitation-resend-limit",
  error: "This invitation was sent recently. Try again later.",
};
const ALREADY_MEMBER = {
  success: false,
  code: "organizations.invitation-already-member",
  error: "This person is already a member of the organization",
};
const OTHER_ACTIVE = {
  success: false,
  code: "organizations.invitation-other-active",
  error:
    "Another invitation for this address is still valid. Send that one again or cancel it.",
};
const FAILED = {
  success: false,
  code: "organizations.invitation-resend-failed",
  error: "Could not send the invitation again",
};
const INVALID = {
  success: false,
  code: "core.invalid-input",
  error: "Invalid data",
};
const UNCONFIRMED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};

let outbox: MailCapture;
let invitationCount = 0;

function user(id: string, name: string, email: string) {
  return { id, name, email, role: "user", banned: false };
}

function addInvitation(overrides: Record<string, unknown> = {}): string {
  invitationCount += 1;
  const row = {
    id: testId(`resend-invitation-${invitationCount}`),
    organizationId: ORG_A,
    email: "bob@example.com",
    role: "member",
    status: "pending",
    expiresAt: TOMORROW,
    createdAt: YESTERDAY,
    inviterId: FIRST_INVITER,
    ...overrides,
  };
  database.tables.invitations.push(row);
  return row.id as string;
}

function stored(id: string) {
  return database.tables.invitations.find((row) => row.id === id);
}

function expiryOf(id: string): string | undefined {
  return (stored(id)?.expiresAt as Date | undefined)?.toISOString();
}

function afterFirstInvitationRead(change: () => void): void {
  const { invitation } = database.prisma;
  let changed = false;
  for (const method of [
    "findFirst",
    "findUnique",
    "findFirstOrThrow",
    "findUniqueOrThrow",
    "findMany",
  ] as const) {
    const read = invitation[method].getMockImplementation() as (
      args: never,
    ) => Promise<unknown>;
    invitation[method].mockImplementation((async (args: never) => {
      const row = await read(args);
      if (!changed) {
        changed = true;
        change();
      }
      return row;
    }) as never);
  }
}

function advance(milliseconds: number): void {
  vi.advanceTimersByTime(milliseconds);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance"], now: NOW });
  Object.assign(
    database,
    createFakePrisma({
      users: [
        user(OWNER_B, "Bruno Owner", "bruno@b.example"),
        user(FIRST_INVITER, "Fred First", "fred@a.example"),
        user(BOB, "Bob", "bob@example.com"),
        user(OWNER_A, "Olga Owner", "olga@a.example"),
      ],
      organizations: [
        { id: ORG_A, name: "Acme", timezone: null },
        { id: ORG_B, name: "Beta", timezone: null },
      ],
      members: [
        { id: "m-1", userId: OWNER_A, organizationId: ORG_A, role: "owner" },
        { id: "m-2", userId: OWNER_B, organizationId: ORG_B, role: "owner" },
      ],
      sessions: [],
      invitations: [],
    }),
  );
  delivered.length = 0;
  intlState.locale = "en";
  mockEnv.APP_URL = "https://app.example.com/";
  mockEnv.MULTI_ORG = true;
  mockGetOrgContext.mockReset();
  mockGetOrgContext.mockResolvedValue(OWNER_CONTEXT);
  mockRevalidatePath.mockReset();
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
  vi.useRealTimers();
});

describe("resendInvitationCommand: sending", () => {
  it.each([
    ["valid until tomorrow", TOMORROW],
    ["expired since yesterday", YESTERDAY],
    ["without an expiry date", null],
  ])(
    "an invitation %s is mailed once and lasts 48 hours from now",
    async (_name, expiresAt) => {
      const id = addInvitation({ expiresAt });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual({
        success: true,
        data: { invitationId: id },
      });

      expect(outbox.sent.map(({ to }) => to)).toEqual(["bob@example.com"]);
      expect(database.tables.invitations).toEqual([
        {
          id,
          organizationId: ORG_A,
          email: "bob@example.com",
          role: "member",
          status: "pending",
          expiresAt: new Date(IN_48_HOURS),
          createdAt: YESTERDAY,
          inviterId: FIRST_INVITER,
        },
      ]);
    },
  );

  it("the mail carries the signed link, the organization and the name of the person who sends it again", async () => {
    addInvitation({ id: "11111111-1111-4111-8111-111111111111" });

    await resendInvitationCommand({
      invitationId: "11111111-1111-4111-8111-111111111111",
    });

    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: "organizations.invitation",
      locale: "en",
      subject: "Invitation to Acme",
    });
    expect(outbox.sent[0]?.html).toContain(
      'href="https://app.example.com/accept-invitation/11111111-1111-4111-8111-111111111111_EQEEpsFeOfkzIeJDN72dRh2UpXIT__6JBJCCPIfkI4A"',
    );
    expect(outbox.sent[0]?.text).toContain(
      "Olga Owner invites you to the organization Acme.",
    );
    expect(outbox.sent[0]?.text).not.toContain("Fred First");
  });

  it("the mail is in the language of the request", async () => {
    intlState.locale = "pl";

    await resendInvitationCommand({ invitationId: addInvitation() });

    expect(outbox.sent[0]).toMatchObject({
      locale: "pl",
      subject: "Zaproszenie do Acme",
    });
  });

  it("emits users.invitation-resent once and never users.invited", async () => {
    const id = addInvitation({ role: "admin" });

    await resendInvitationCommand({ invitationId: id });

    expect(delivered).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invitation-resent",
        scope: "organization",
        organizationId: ORG_A,
        actorUserId: OWNER_A,
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: id, email: "bob@example.com", role: "admin" },
      },
    ]);
  });

  it("refreshes the page with the invitation list", async () => {
    await resendInvitationCommand({ invitationId: addInvitation() });

    expect(mockRevalidatePath).toHaveBeenCalledWith("/users");
  });

  it.each([
    [
      "the mail provider fails",
      () => {
        outbox.restore();
        outbox = captureMail({ fail: "mail.provider-failed" });
      },
    ],
    [
      "the mail cannot be built",
      () => {
        mockEnv.APP_URL = "not a url";
      },
    ],
  ])("when %s the answer is a warning", async (_name, breakMail) => {
    breakMail();
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
      warning: "mail-failed",
    });
    expect(expiryOf(id)).toBe(IN_48_HOURS);
  });

  it("when the mail fails users.invitation-resent is still emitted once", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });
    const id = addInvitation();

    await resendInvitationCommand({ invitationId: id });

    expect(delivered).toEqual([
      expect.objectContaining({
        name: "users.invitation-resent",
        organizationId: ORG_A,
        payload: { invitationId: id, email: "bob@example.com", role: "member" },
      }),
    ]);
  });
});

describe("resendInvitationCommand: the sender", () => {
  it.each([
    [OWNER_CONTEXT, "Olga Owner invites you to the organization Acme."],
    [
      { ...ADMIN_CONTEXT, userId: FIRST_INVITER },
      "Fred First invites you to the organization Acme.",
    ],
  ])("the mail of %j says %s", async (context, sentence) => {
    mockGetOrgContext.mockResolvedValue(context);

    await resendInvitationCommand({ invitationId: addInvitation() });

    expect(outbox.sent[0]?.text).toContain(sentence);
  });

  it("without a user row the mail goes out without a name", async () => {
    database.tables.users = database.tables.users.filter(
      ({ id }) => id !== OWNER_A,
    );
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]?.text).toContain(
      "You have been invited to the organization Acme.",
    );
  });

  it("reads only the name of the organization with the invitation", async () => {
    const id = addInvitation();

    await resendInvitationCommand({ invitationId: id });

    expect(
      await database.prisma.invitation.findFirst.mock.results[0]?.value,
    ).toEqual({
      id,
      email: "bob@example.com",
      role: "member",
      organization: { name: "Acme" },
    });
  });
});

describe("resendInvitationCommand: the log", () => {
  it("has no entry about a mail that was delivered", async () => {
    await resendInvitationCommand({ invitationId: addInvitation() });

    expect(outbox.sent).toHaveLength(1);
    expect(mockLogger.error).not.toHaveBeenCalled();
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("names the invitation and the code of a mail that was not delivered, nothing else", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });
    const id = addInvitation();

    await resendInvitationCommand({ invitationId: id });

    expect(mockLogger.error.mock.calls).toEqual([
      [
        "[ORG] Invitation email not delivered",
        { invitationId: id, code: "mail.provider-failed" },
      ],
    ]);
  });

  it.each([
    [
      "an error",
      new TypeError("bob@example.com accept-invitation/11111111_secret"),
      "TypeError",
    ],
    [
      "something that is not an error",
      "bob@example.com accept-invitation/11111111_secret",
      "unknown",
    ],
  ])(
    "when sending throws %s it names the invitation and the kind, never the text",
    async (_name, thrown, err) => {
      database.prisma.user.findUnique.mockRejectedValue(thrown);
      const id = addInvitation();

      expect(await resendInvitationCommand({ invitationId: id })).toEqual({
        success: true,
        data: { invitationId: id },
        warning: "mail-failed",
      });

      expect(outbox.sent).toEqual([]);
      expect(mockLogger.error.mock.calls).toEqual([
        [
          "[ORG] Failed to send the invitation email",
          { invitationId: id, err },
        ],
      ]);
    },
  );
});

describe("resendInvitationCommand: the dev console", () => {
  it("shows a command that any signed-in member of the organization can reach", async () => {
    const commands: unknown[] = [];
    installDevtoolsSink(
      {
        record: (kind, data) => {
          if (kind === "command") {
            commands.push(data);
          }
        },
      },
      vi.fn(),
    );

    await resendInvitationCommand({ invitationId: addInvitation() }).finally(
      () => removeDevtoolsSink(),
    );

    expect(commands).toEqual([
      expect.objectContaining({
        key: "organizations.resend-invitation",
        access: "session",
      }),
    ]);
  });
});

describe("resendInvitationCommand: the request carries only the id", () => {
  it("a role, an address and an organization in the input change nothing", async () => {
    const id = addInvitation();

    const result = await resendInvitationCommand({
      invitationId: id,
      role: "admin",
      email: "eve@example.com",
      organizationId: ORG_B,
      expiresAt: "2030-01-01T00:00:00.000Z",
    });

    expect(result).toEqual({ success: true, data: { invitationId: id } });
    expect(outbox.sent.map(({ to }) => to)).toEqual(["bob@example.com"]);
    expect(stored(id)).toMatchObject({
      role: "member",
      email: "bob@example.com",
      organizationId: ORG_A,
    });
    expect(expiryOf(id)).toBe(IN_48_HOURS);
  });

  it.each([
    [undefined],
    [null],
    ["11111111-1111-4111-8111-111111111111"],
    [{}],
    [{ invitationId: null }],
    [{ invitationId: "" }],
    [{ invitationId: "inv-1" }],
    [{ invitationId: ["11111111-1111-4111-8111-111111111111"] }],
    [{ invitationId: { not: "11111111-1111-4111-8111-111111111111" } }],
    [{ email: "bob@example.com" }],
  ])("the input %j is refused as invalid", async (input) => {
    addInvitation();

    expect(await resendInvitationCommand(input)).toEqual(INVALID);
    expect(outbox.sent).toEqual([]);
  });
});

describe("resendInvitationCommand: who may send", () => {
  it.each([
    ["a member", MEMBER_CONTEXT, "member"],
    [
      "a custom role based on member",
      { ...MEMBER_CONTEXT, memberRole: "accountant" },
      "member",
    ],
    [
      "an admin without the permissions of the invited role",
      { ...ADMIN_CONTEXT, memberRole: "office-admin" },
      "accountant",
    ],
    ["an admin, for a role only owners give", ADMIN_CONTEXT, "trusted-admin"],
    ["an owner, for the role owner", OWNER_CONTEXT, "owner"],
    ["an owner, for a role that is not declared", OWNER_CONTEXT, "boss"],
  ])("%s is denied", async (_name, context, role) => {
    mockGetOrgContext.mockResolvedValue(context);
    const id = addInvitation({ role });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(DENIED);
    expect(outbox.sent).toEqual([]);
    expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
    expect(delivered).toEqual([]);
  });

  it.each([
    [
      "an admin based role that holds the permissions of the invited role",
      { ...ADMIN_CONTEXT, memberRole: "files-admin" },
      "accountant",
    ],
    ["an admin, for a member", ADMIN_CONTEXT, "member"],
    ["an owner, for a role only owners give", OWNER_CONTEXT, "trusted-admin"],
    [
      "a global admin who is a member of the organization",
      { ...MEMBER_CONTEXT, userRole: "admin" },
      "member",
    ],
  ])("%s may send", async (_name, context, role) => {
    mockGetOrgContext.mockResolvedValue(context);
    const id = addInvitation({ role });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(stored(id)?.role).toBe(role);
    expect(outbox.sent).toHaveLength(1);
  });

  it("is blocked while impersonating, also with a service mode confirmation", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      impersonatedBy: testId("support"),
    });
    const id = addInvitation();
    const blocked = {
      success: false,
      code: "core.impersonation-blocked",
      error:
        "This action is not available while you act as another user. Return to your own account first.",
    };

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      blocked,
    );
    expect(
      await resendInvitationCommand(
        { invitationId: id },
        { serviceModeConfirmed: true, organizationId: ORG_A },
      ),
    ).toEqual(blocked);
    expect(outbox.sent).toEqual([]);
    expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
  });

  it("is refused when the organizations module is not installed", async () => {
    const id = addInvitation();
    const all = installedModules.splice(0);
    installedModules.push(...all.filter(({ key }) => key !== "organizations"));

    const result = await resendInvitationCommand({ invitationId: id }).finally(
      () => {
        installedModules.splice(0, installedModules.length, ...all);
      },
    );

    expect(result).toEqual(FAILED);
    expect(outbox.sent).toEqual([]);
    expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
  });

  it("fails without a mail when there is no session", async () => {
    mockGetOrgContext.mockRejectedValue(new Error("no session"));
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(FAILED);
    expect(outbox.sent).toEqual([]);
    expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
  });

  it.each([
    [undefined],
    [{ serviceModeConfirmed: true, organizationId: ORG_B }],
    [{ serviceModeConfirmed: false, organizationId: ORG_A }],
  ])(
    "in service mode the confirmation %j is not enough",
    async (confirmation) => {
      mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);
      const id = addInvitation();

      expect(
        await resendInvitationCommand({ invitationId: id }, confirmation),
      ).toEqual(UNCONFIRMED);
      expect(outbox.sent).toEqual([]);
      expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
    },
  );

  it("in service mode the confirmed organization sends the mail", async () => {
    mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);
    const id = addInvitation();

    const result = await resendInvitationCommand(
      { invitationId: id },
      { serviceModeConfirmed: true, organizationId: ORG_A },
    );

    expect(result).toEqual({ success: true, data: { invitationId: id } });
    expect(outbox.sent).toHaveLength(1);
    expect(delivered).toEqual([expect.objectContaining({ serviceMode: true })]);
  });
});

describe("resendInvitationCommand: only a pending invitation of the active organization", () => {
  it("an unknown id and an invitation of another organization get the same answer", async () => {
    const foreign = addInvitation({ organizationId: ORG_B });

    expect(
      await resendInvitationCommand({ invitationId: testId("nobody") }),
    ).toEqual(NOT_PENDING);
    expect(await resendInvitationCommand({ invitationId: foreign })).toEqual(
      NOT_PENDING,
    );
    expect(outbox.sent).toEqual([]);
    expect(expiryOf(foreign)).toBe("2026-12-24T12:00:00.000Z");
    expect(delivered).toEqual([]);
  });

  it.each(["accepted", "canceled", "rejected"])(
    "an invitation with the status %s is refused",
    async (status) => {
      const id = addInvitation({ status });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        NOT_PENDING,
      );
      expect(outbox.sent).toEqual([]);
      expect(stored(id)).toMatchObject({ status, expiresAt: TOMORROW });
    },
  );

  it("an accepted invitation of a person who is a member is no longer pending", async () => {
    database.tables.members.push({
      id: "m-3",
      userId: BOB,
      organizationId: ORG_A,
      role: "member",
    });

    expect(
      await resendInvitationCommand({
        invitationId: addInvitation({ status: "accepted" }),
      }),
    ).toEqual(NOT_PENDING);
    expect(outbox.sent).toEqual([]);
  });

  it.each([{ status: "canceled" }, { organizationId: ORG_B }])(
    "a row that changes to %j between the read and the write is refused",
    async (change) => {
      const id = addInvitation();
      afterFirstInvitationRead(() => {
        Object.assign(stored(id) ?? {}, change);
      });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        NOT_PENDING,
      );
      expect(stored(id)).toMatchObject(change);
      expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
      expect(outbox.sent).toEqual([]);
      expect(delivered).toEqual([]);
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("sends no mail when the new date cannot be stored", async () => {
    const id = addInvitation();
    const refusal = new Error("database is down");
    database.prisma.invitation.update.mockRejectedValue(refusal);
    database.prisma.invitation.updateMany.mockRejectedValue(refusal);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(FAILED);
    expect(outbox.sent).toEqual([]);
    expect(delivered).toEqual([]);
  });

  it.each(["bob@example.com", "Bob@Example.com"])(
    "a person who has joined is refused when invited as %s",
    async (email) => {
      database.tables.members.push({
        id: "m-3",
        userId: BOB,
        organizationId: ORG_A,
        role: "member",
      });
      const id = addInvitation({ email });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        ALREADY_MEMBER,
      );
      expect(outbox.sent).toEqual([]);
      expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
      expect(delivered).toEqual([]);
    },
  );

  it("a member of another organization can still be invited again", async () => {
    database.tables.members.push({
      id: "m-3",
      userId: BOB,
      organizationId: ORG_B,
      role: "member",
    });
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(outbox.sent).toHaveLength(1);
  });
});

describe("resendInvitationCommand: another invitation for the same address", () => {
  it.each(["bob@example.com", "Bob@Example.COM"])(
    "while the one for %s is valid, this one is refused without a mail, a new date or an event",
    async (email) => {
      const id = addInvitation({ role: "admin", expiresAt: YESTERDAY });
      const other = addInvitation({ email });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        OTHER_ACTIVE,
      );
      expect(outbox.sent).toEqual([]);
      expect(expiryOf(id)).toBe("2026-12-22T12:00:00.000Z");
      expect(expiryOf(other)).toBe("2026-12-24T12:00:00.000Z");
      expect(delivered).toEqual([]);
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("two valid invitations for one address refuse each other", async () => {
    const first = addInvitation();
    const second = addInvitation();

    expect(await resendInvitationCommand({ invitationId: first })).toEqual(
      OTHER_ACTIVE,
    );
    expect(await resendInvitationCommand({ invitationId: second })).toEqual(
      OTHER_ACTIVE,
    );
    expect(outbox.sent).toEqual([]);
  });

  it("the refusals use up no limit: after the other one is canceled this one is sent at once", async () => {
    const id = addInvitation();
    const other = addInvitation();
    for (const expected of [
      OTHER_ACTIVE,
      OTHER_ACTIVE,
      OTHER_ACTIVE,
      OTHER_ACTIVE,
      OTHER_ACTIVE,
      OTHER_ACTIVE,
    ]) {
      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        expected,
      );
    }
    Object.assign(stored(other) ?? {}, { status: "canceled" });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(outbox.sent).toHaveLength(1);
  });

  it("is named before the limit when both apply", async () => {
    const id = addInvitation();
    await resendInvitationCommand({ invitationId: id });
    addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      OTHER_ACTIVE,
    );
    expect(outbox.sent).toHaveLength(1);
  });

  it("a person who may not send learns only that they are denied", async () => {
    mockGetOrgContext.mockResolvedValue(MEMBER_CONTEXT);
    const id = addInvitation();
    addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(DENIED);
  });

  it("a person who has joined is named as a member first", async () => {
    database.tables.members.push({
      id: "m-3",
      userId: BOB,
      organizationId: ORG_A,
      role: "member",
    });
    const id = addInvitation();
    addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      ALREADY_MEMBER,
    );
  });

  it("one that is valid for one more millisecond is a reason to refuse", async () => {
    const id = addInvitation();
    addInvitation({ expiresAt: new Date("2026-12-23T12:00:00.001Z") });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      OTHER_ACTIVE,
    );
  });

  it.each([
    ["expired yesterday", { expiresAt: YESTERDAY }],
    ["ends right now", { expiresAt: NOW }],
    ["has no expiry date", { expiresAt: null }],
    ["is canceled", { status: "canceled" }],
    ["is accepted", { status: "accepted" }],
    ["is rejected", { status: "rejected" }],
    ["belongs to another organization", { organizationId: ORG_B }],
    ["is for another address", { email: "bobby@example.com" }],
  ])("one that %s is no reason to refuse", async (_name, overrides) => {
    const id = addInvitation();
    addInvitation(overrides);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(outbox.sent).toHaveLength(1);
  });
});

describe("resendInvitationCommand: how often", () => {
  it("a second click within 60 seconds is refused, after 60 seconds it sends", async () => {
    const id = addInvitation();
    await resendInvitationCommand({ invitationId: id });
    advance(59_000);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      LIMITED,
    );
    expect(outbox.sent).toHaveLength(1);
    expect(expiryOf(id)).toBe(IN_48_HOURS);
    expect(delivered).toHaveLength(1);

    advance(1_000);
    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(outbox.sent).toHaveLength(2);
    expect(expiryOf(id)).toBe("2026-12-25T12:01:00.000Z");
  });

  it("a failed mail counts: a second click within 60 seconds is refused, after 60 seconds it sends", async () => {
    outbox.restore();
    outbox = captureMail({ fail: "mail.provider-failed" });
    const id = addInvitation();
    expect(await resendInvitationCommand({ invitationId: id })).toMatchObject({
      success: true,
      warning: "mail-failed",
    });
    outbox.restore();
    outbox = captureMail();
    advance(59_000);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      LIMITED,
    );
    expect(outbox.sent).toEqual([]);

    advance(1_000);
    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(outbox.sent).toHaveLength(1);
  });

  it("two clicks at the same moment send one mail", async () => {
    const id = addInvitation();

    const results = await Promise.all([
      resendInvitationCommand({ invitationId: id }),
      resendInvitationCommand({ invitationId: id }),
    ]);

    expect(results).toContainEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(results).toContainEqual(LIMITED);
    expect(outbox.sent).toHaveLength(1);
  });

  it("the id in capital letters counts as the same invitation", async () => {
    const id = addInvitation();
    await resendInvitationCommand({ invitationId: id });

    expect(
      await resendInvitationCommand({ invitationId: id.toUpperCase() }),
    ).toEqual(LIMITED);
    expect(outbox.sent).toHaveLength(1);
  });

  it("another person cannot send the same invitation within 60 seconds", async () => {
    const id = addInvitation();
    await resendInvitationCommand({ invitationId: id });
    mockGetOrgContext.mockResolvedValue({
      ...ADMIN_CONTEXT,
      userId: FIRST_INVITER,
    });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      LIMITED,
    );
    expect(outbox.sent).toHaveLength(1);
  });

  it("the same person can send another invitation at once", async () => {
    const first = addInvitation();
    const second = addInvitation({ email: "carol@example.com" });
    await resendInvitationCommand({ invitationId: first });

    expect(await resendInvitationCommand({ invitationId: second })).toEqual({
      success: true,
      data: { invitationId: second },
    });
    expect(outbox.sent.map(({ to }) => to)).toEqual([
      "bob@example.com",
      "carol@example.com",
    ]);
  });

  it("five mails go out in an hour, the sixth is refused, and refused clicks do not count", async () => {
    const id = addInvitation();
    const send = async () =>
      (await resendInvitationCommand({ invitationId: id })).success;

    expect(await send()).toBe(true);
    expect(await send()).toBe(false);
    expect(await send()).toBe(false);
    advance(60_000);
    expect(await send()).toBe(true);
    advance(60_000);
    expect(await send()).toBe(true);
    advance(60_000);
    expect(await send()).toBe(true);
    advance(60_000);
    expect(await send()).toBe(true);
    expect(outbox.sent).toHaveLength(5);

    advance(120_000);
    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      LIMITED,
    );
    expect(outbox.sent).toHaveLength(5);

    advance(3_600_000);
    expect(await send()).toBe(true);
    expect(outbox.sent).toHaveLength(6);
  });

  it("the hour limit still holds shortly before the hour ends", async () => {
    const id = addInvitation();
    await resendInvitationCommand({ invitationId: id });
    for (const pause of [60_000, 60_000, 60_000, 60_000]) {
      advance(pause);
      await resendInvitationCommand({ invitationId: id });
    }
    expect(outbox.sent).toHaveLength(5);
    advance(3_300_000);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      LIMITED,
    );
    expect(outbox.sent).toHaveLength(5);
  });

  it("refused people do not use up the limit of an invitation", async () => {
    const id = addInvitation();
    mockGetOrgContext.mockResolvedValue(MEMBER_CONTEXT);
    expect(await resendInvitationCommand({ invitationId: id })).toEqual(DENIED);
    mockGetOrgContext.mockResolvedValue(OWNER_B_CONTEXT);
    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      NOT_PENDING,
    );
    mockGetOrgContext.mockResolvedValue(OWNER_CONTEXT);

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
  });
});

describe("resendInvitationCommand: with one organization only a global admin may send", () => {
  beforeEach(() => {
    mockEnv.MULTI_ORG = false;
  });

  it.each([
    ["an owner, an invitation valid until tomorrow", OWNER_CONTEXT, TOMORROW],
    ["an owner, an expired invitation", OWNER_CONTEXT, YESTERDAY],
    ["an admin, an invitation valid until tomorrow", ADMIN_CONTEXT, TOMORROW],
    ["an admin, an expired invitation", ADMIN_CONTEXT, YESTERDAY],
  ])(
    "%s of the organization without a global role is denied and nothing changes",
    async (_name, context, expiresAt) => {
      mockGetOrgContext.mockResolvedValue(context);
      const id = addInvitation({ expiresAt });

      expect(await resendInvitationCommand({ invitationId: id })).toEqual(
        DENIED,
      );
      expect(stored(id)?.expiresAt).toEqual(expiresAt);
      expect(outbox.sent).toEqual([]);
      expect(delivered).toEqual([]);
      expect(mockRevalidatePath).not.toHaveBeenCalled();
    },
  );

  it("an owner without a global role is denied before the invitation is read", async () => {
    const id = addInvitation();
    const readBeforeCheck = new Error("read before the permission check");
    const { invitation } = database.prisma;
    for (const method of [
      "findFirst",
      "findUnique",
      "findFirstOrThrow",
      "findUniqueOrThrow",
      "findMany",
      "update",
      "updateMany",
    ] as const) {
      invitation[method].mockRejectedValue(readBeforeCheck);
    }

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(DENIED);
  });

  it("an owner without a global role gets the same denial for an id that does not exist", async () => {
    expect(
      await resendInvitationCommand({
        invitationId: testId("no-such-invitation"),
      }),
    ).toEqual(DENIED);
  });

  it.each([
    [
      "a global admin who is a member",
      { ...MEMBER_CONTEXT, userRole: "admin" },
    ],
    [
      "a global admin who is the owner",
      { ...OWNER_CONTEXT, userRole: "admin" },
    ],
    [
      "a superadmin who is a member",
      { ...MEMBER_CONTEXT, userRole: "superadmin" },
    ],
  ])("%s sends it and it lasts 48 hours from now", async (_name, context) => {
    mockGetOrgContext.mockResolvedValue(context);
    const id = addInvitation({ expiresAt: YESTERDAY });

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(expiryOf(id)).toBe(IN_48_HOURS);
    expect(outbox.sent.map(({ to }) => to)).toEqual(["bob@example.com"]);
  });

  it("a superadmin in service mode sends it with the confirmation", async () => {
    mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);
    const id = addInvitation();

    expect(
      await resendInvitationCommand(
        { invitationId: id },
        { serviceModeConfirmed: true, organizationId: ORG_A },
      ),
    ).toEqual({ success: true, data: { invitationId: id } });
    expect(expiryOf(id)).toBe(IN_48_HOURS);
  });

  it("a superadmin in service mode still needs the confirmation", async () => {
    mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(
      UNCONFIRMED,
    );
    expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
  });

  it("a global admin of organization A gets no invitation of organization B", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      userRole: "admin",
    });
    const foreign = addInvitation({ organizationId: ORG_B });

    expect(await resendInvitationCommand({ invitationId: foreign })).toEqual(
      NOT_PENDING,
    );
    expect(expiryOf(foreign)).toBe("2026-12-24T12:00:00.000Z");
    expect(outbox.sent).toEqual([]);
  });

  it("an owner acting as another user is still blocked as impersonation", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...OWNER_CONTEXT,
      userRole: "admin",
      impersonatedBy: testId("support"),
    });
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toMatchObject({
      success: false,
      code: "core.impersonation-blocked",
    });
    expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
  });
});

describe("resendInvitationCommand: with many organizations the organization role decides", () => {
  it.each([
    ["an owner", OWNER_CONTEXT],
    ["an admin", ADMIN_CONTEXT],
  ])("%s without a global role sends it", async (_name, context) => {
    mockGetOrgContext.mockResolvedValue(context);
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual({
      success: true,
      data: { invitationId: id },
    });
    expect(expiryOf(id)).toBe(IN_48_HOURS);
  });

  it("a member without a global role is denied", async () => {
    mockGetOrgContext.mockResolvedValue(MEMBER_CONTEXT);
    const id = addInvitation();

    expect(await resendInvitationCommand({ invitationId: id })).toEqual(DENIED);
    expect(expiryOf(id)).toBe("2026-12-24T12:00:00.000Z");
  });
});
