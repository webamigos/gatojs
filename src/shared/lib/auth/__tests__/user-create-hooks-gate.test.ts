import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockEnv,
  mockGetOAuthState,
  writtenMembers,
  acceptedInvitations,
  events,
} = vi.hoisted(() => ({
  mockPrisma: {
    invitation: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    organization: { findFirst: vi.fn(), create: vi.fn() },
    member: { create: vi.fn(), findFirst: vi.fn() },
    user: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  mockGetOAuthState: vi.fn(),
  writtenMembers: [] as Array<Record<string, unknown>>,
  acceptedInvitations: [] as string[],
  events: [] as Array<{
    name: string;
    organizationId: string;
    payload: unknown;
  }>,
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("better-auth/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("better-auth/api")>()),
  getOAuthState: mockGetOAuthState,
}));
vi.mock("@/server-registry.generated", async () => {
  const record = (event: {
    name: string;
    organizationId: string;
    payload: unknown;
  }) => {
    events.push({
      name: event.name,
      organizationId: event.organizationId,
      payload: event.payload,
    });
  };
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    gatoConfig: {},
    authPlugins: [],
    auditSinks: [],
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleEvents: [],
    moduleCommandHooks: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "auth.signed-up": { id: "probe.signed-up", run: record },
          "users.invitation-accepted": {
            id: "probe.invitation-accepted",
            run: record,
          },
          "organizations.member-added": {
            id: "probe.member-added",
            run: record,
          },
          "organizations.created": { id: "probe.created", run: record },
        },
      },
    ],
  };
});

import { userCreateAfter, userCreateBefore } from "../user-create-hooks";
import { withInviteSignup } from "../invite-signup-scope";

type BeforeContext = Parameters<typeof userCreateBefore>[1];
type AfterUser = Parameters<typeof userCreateAfter>[0];

const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const INV_A_ID = "11111111-1111-4111-8111-111111111111";
const INV_B_ID = "22222222-2222-4222-8222-222222222222";

const LINK_A =
  "11111111-1111-4111-8111-111111111111_QZoT4hR2QF4B7DXUDQe2eP5xbN3dxHbZNoOnwWw26-U";
const LINK_B =
  "22222222-2222-4222-8222-222222222222_Mn4miFHTdSxPxyTbZeDl8bz4wnLU-kUJ_qXTZ4ggQ7A";

const INV_A = {
  id: INV_A_ID,
  organizationId: ORG_A,
  email: "new@example.com",
  role: "member",
  status: "pending",
  expiresAt: new Date("2099-12-24T00:00:00.000Z"),
  createdAt: new Date("2026-12-10T00:00:00.000Z"),
};

const INV_B = {
  ...INV_A,
  id: INV_B_ID,
  organizationId: ORG_B,
  role: "admin",
  createdAt: new Date("2026-12-12T00:00:00.000Z"),
};

const SIGNUP_DISABLED = {
  status: "FORBIDDEN",
  body: { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" },
};

const newUserFields = {
  email: "new@example.com",
  name: "Nowy",
  emailVerified: false,
  image: null,
  createdAt: new Date("2026-12-17T10:00:00.000Z"),
  updatedAt: new Date("2026-12-17T10:00:00.000Z"),
} as unknown as Parameters<typeof userCreateBefore>[0];

const verifiedUserFields = {
  ...newUserFields,
  emailVerified: true,
} as unknown as Parameters<typeof userCreateBefore>[0];

const createdUser = {
  ...newUserFields,
  id: "user-new",
} as unknown as AfterUser;

function endpointContext(
  path: string | undefined,
  body: unknown,
): BeforeContext {
  return {
    path,
    body,
    query: {},
    headers: undefined,
  } as unknown as BeforeContext;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return null;
}

beforeEach(() => {
  vi.resetAllMocks();
  mockEnv.AUTH_PUBLIC_SIGNUP = false;
  mockEnv.MULTI_ORG = false;
  writtenMembers.length = 0;
  acceptedInvitations.length = 0;
  events.length = 0;
  mockGetOAuthState.mockResolvedValue(null);
  mockPrisma.invitation.findMany.mockResolvedValue([INV_A, INV_B]);
  mockPrisma.invitation.findFirst.mockImplementation(
    async (args: { where: { id?: string } }) =>
      [INV_A, INV_B].find((row) => row.id === args.where.id) ?? null,
  );
  mockPrisma.organization.findFirst.mockResolvedValue({ id: ORG_A });
  mockPrisma.member.create.mockImplementation(
    (args: { data: Record<string, unknown> }) => {
      writtenMembers.push(args.data);
      return { ...args.data, id: `mem-of-${String(args.data.userId)}` };
    },
  );
  mockPrisma.invitation.update.mockImplementation(
    (args: { where: { id: string } }) => {
      acceptedInvitations.push(args.where.id);
      return { id: args.where.id };
    },
  );
  mockPrisma.$transaction.mockImplementation(async (ops: unknown) =>
    Array.isArray(ops) ? Promise.all(ops) : undefined,
  );
});

describe("userCreateBefore then userCreateAfter with the same context", () => {
  it("an invited /sign-up/email applies the membership once and emits auth.signed-up, users.invitation-accepted and organizations.member-added for ORG_A", async () => {
    const context = endpointContext("/sign-up/email", {
      email: "new@example.com",
      invitationId: LINK_A,
    });

    await userCreateBefore(newUserFields, context);
    await userCreateAfter(createdUser, context);

    expect(writtenMembers).toEqual([
      { organizationId: ORG_A, userId: "user-new", role: "member" },
    ]);
    expect(acceptedInvitations).toEqual([INV_A_ID]);
    expect(events).toEqual([
      {
        name: "auth.signed-up",
        organizationId: ORG_A,
        payload: { userId: "user-new", email: "new@example.com" },
      },
      {
        name: "users.invitation-accepted",
        organizationId: ORG_A,
        payload: { invitationId: INV_A_ID, userId: "user-new" },
      },
      {
        name: "organizations.member-added",
        organizationId: ORG_A,
        payload: {
          memberId: "mem-of-user-new",
          userId: "user-new",
          role: "member",
        },
      },
    ]);
  });

  it("a verified /callback/google sign-up emits auth.signed-up too, not only email sign-ups", async () => {
    const context = endpointContext("/callback/google", undefined);

    await userCreateBefore(verifiedUserFields, context);
    await userCreateAfter(createdUser, context);

    expect(events.map((event) => event.name)).toEqual([
      "auth.signed-up",
      "users.invitation-accepted",
      "organizations.member-added",
    ]);
    expect(events[0]).toEqual({
      name: "auth.signed-up",
      organizationId: ORG_A,
      payload: { userId: "user-new", email: "new@example.com" },
    });
  });

  it("a public MULTI_ORG=false /callback/google sign-up joins the oldest organization and emits auth.signed-up and organizations.member-added", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = true;
    mockPrisma.invitation.findMany.mockResolvedValue([]);
    const context = endpointContext("/callback/google", undefined);

    await userCreateBefore(verifiedUserFields, context);
    await userCreateAfter(createdUser, context);

    expect(writtenMembers).toEqual([
      { organizationId: ORG_A, userId: "user-new", role: "member" },
    ]);
    expect(events).toEqual([
      {
        name: "auth.signed-up",
        organizationId: ORG_A,
        payload: { userId: "user-new", email: "new@example.com" },
      },
      {
        name: "organizations.member-added",
        organizationId: ORG_A,
        payload: {
          memberId: "mem-of-user-new",
          userId: "user-new",
          role: "member",
        },
      },
    ]);
  });

  it("userCreateAfter with a different context object applies nothing and emits nothing", async () => {
    await userCreateBefore(
      newUserFields,
      endpointContext("/sign-up/email", {
        email: "new@example.com",
        invitationId: LINK_A,
      }),
    );

    await userCreateAfter(
      createdUser,
      endpointContext("/sign-up/email", {
        email: "new@example.com",
        invitationId: LINK_A,
      }),
    );

    expect(writtenMembers).toEqual([]);
    expect(events).toEqual([]);
  });

  it("a refused second request does not reuse the first request's membership", async () => {
    const first = endpointContext("/sign-up/email", {
      email: "new@example.com",
      invitationId: LINK_A,
    });
    const second = endpointContext("/sign-up/email", {
      email: "new@example.com",
    });

    await userCreateBefore(newUserFields, first);
    const refused = await rejection(userCreateBefore(newUserFields, second));
    await userCreateAfter(createdUser, second);

    expect(refused).toMatchObject(SIGNUP_DISABLED);
    expect(writtenMembers).toEqual([]);
    expect(events).toEqual([]);
  });

  it("userCreateAfter with a context that only carries a signupMembership property applies nothing", async () => {
    await userCreateAfter(createdUser, {
      path: "/sign-up/email",
      signupMembership: {
        action: "join",
        organizationId: ORG_B,
        role: "owner",
      },
    } as unknown as BeforeContext);

    expect(writtenMembers).toEqual([]);
    expect(events).toEqual([]);
  });

  it("userCreateAfter without a context applies nothing and emits nothing", async () => {
    await userCreateAfter(createdUser, null);

    expect(writtenMembers).toEqual([]);
    expect(events).toEqual([]);
  });
});

describe("userCreateBefore: the hint on OAuth paths comes only from the server context of the OAuth state", () => {
  it("a top-level invitationId in the OAuth state (client additionalData) is ignored → joins ORG_A through the oldest invitation", async () => {
    mockGetOAuthState.mockResolvedValue({
      callbackURL: "/",
      codeVerifier: "v",
      expiresAt: 0,
      invitationId: INV_B_ID,
    });
    const context = endpointContext("/callback/google", undefined);

    await userCreateBefore(verifiedUserFields, context);
    await userCreateAfter(createdUser, context);

    expect(writtenMembers).toEqual([
      { organizationId: ORG_A, userId: "user-new", role: "member" },
    ]);
  });

  it("serverContext.invitationId INV_B picks ORG_B even when the top level names INV_A", async () => {
    mockGetOAuthState.mockResolvedValue({
      callbackURL: "/",
      codeVerifier: "v",
      expiresAt: 0,
      invitationId: INV_A_ID,
      serverContext: { invitationId: INV_B_ID },
    });
    const context = endpointContext("/callback/google", undefined);

    await userCreateBefore(verifiedUserFields, context);
    await userCreateAfter(createdUser, context);

    expect(writtenMembers).toEqual([
      { organizationId: ORG_B, userId: "user-new", role: "admin" },
    ]);
    expect(acceptedInvitations).toEqual([INV_B_ID]);
  });

  it("an unverified provider email with the link value of INV_A in serverContext joins ORG_A", async () => {
    mockGetOAuthState.mockResolvedValue({
      callbackURL: "/",
      codeVerifier: "v",
      expiresAt: 0,
      serverContext: { invitationId: LINK_A },
    });
    const context = endpointContext("/callback/google", undefined);

    await userCreateBefore(newUserFields, context);
    await userCreateAfter(createdUser, context);

    expect(writtenMembers).toEqual([
      { organizationId: ORG_A, userId: "user-new", role: "member" },
    ]);
  });

  it.each([
    ["the bare id of INV_A", INV_A_ID],
    ["INV_A with the proof of INV_B", `${INV_A_ID}_${LINK_B.slice(37)}`],
  ])(
    "an unverified provider email needs its own link value in serverContext, tried with %s",
    async (_label, invitationId) => {
      mockGetOAuthState.mockResolvedValue({
        callbackURL: "/",
        codeVerifier: "v",
        expiresAt: 0,
        serverContext: { invitationId },
      });

      const error = await rejection(
        userCreateBefore(
          newUserFields,
          endpointContext("/callback/google", undefined),
        ),
      );

      expect(error).toMatchObject(SIGNUP_DISABLED);
    },
  );

  it("an unverified provider email with only a top-level invitationId is refused", async () => {
    mockGetOAuthState.mockResolvedValue({
      callbackURL: "/",
      codeVerifier: "v",
      expiresAt: 0,
      invitationId: INV_A_ID,
    });

    const error = await rejection(
      userCreateBefore(
        newUserFields,
        endpointContext("/callback/google", undefined),
      ),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });

  it("/sign-up/email does not depend on the OAuth state", async () => {
    mockGetOAuthState.mockRejectedValue(
      new Error("no OAuth state in this request"),
    );
    const context = endpointContext("/sign-up/email", {
      email: "new@example.com",
      invitationId: LINK_B,
    });

    await userCreateBefore(newUserFields, context);
    await userCreateAfter(createdUser, context);

    expect(writtenMembers).toEqual([
      { organizationId: ORG_B, userId: "user-new", role: "admin" },
    ]);
  });
});

describe("userCreateBefore: default deny and the admin exemption", () => {
  it.each([false, true])(
    "a missing context counts as an unknown path → SIGNUP_DISABLED with publicSignup=%s",
    async (publicSignup) => {
      mockEnv.AUTH_PUBLIC_SIGNUP = publicSignup;

      const error = await rejection(userCreateBefore(verifiedUserFields, null));

      expect(error).toMatchObject(SIGNUP_DISABLED);
    },
  );

  it.each([false, true])(
    "/sign-in/anonymous → SIGNUP_DISABLED with publicSignup=%s",
    async (publicSignup) => {
      mockEnv.AUTH_PUBLIC_SIGNUP = publicSignup;

      const error = await rejection(
        userCreateBefore(
          verifiedUserFields,
          endpointContext("/sign-in/anonymous", {}),
        ),
      );

      expect(error).toMatchObject(SIGNUP_DISABLED);
    },
  );

  it.each([
    [false, false],
    [true, true],
  ])(
    "/admin/create-user with publicSignup=%s and MULTI_ORG=%s creates the user without membership or events",
    async (publicSignup, multiOrg) => {
      mockEnv.AUTH_PUBLIC_SIGNUP = publicSignup;
      mockEnv.MULTI_ORG = multiOrg;
      const context = endpointContext("/admin/create-user", {
        email: "new@example.com",
      });

      await userCreateBefore(newUserFields, context);
      await userCreateAfter(createdUser, context);

      expect(writtenMembers).toEqual([]);
      expect(events).toEqual([]);
    },
  );
});

describe("userCreateBefore and userCreateAfter inside withInviteSignup", () => {
  it("marks the email verified, records the member id and emits nothing", async () => {
    const context = endpointContext("/sign-up/email", {
      email: "new@example.com",
      invitationId: INV_A_ID,
    });

    const outcome = await withInviteSignup(async () => {
      const before = await userCreateBefore(newUserFields, context);
      await userCreateAfter(createdUser, context);
      return before;
    });

    expect(outcome).toEqual({
      result: {
        data: {
          email: "new@example.com",
          name: "Nowy",
          emailVerified: true,
          image: null,
          createdAt: new Date("2026-12-17T10:00:00.000Z"),
          updatedAt: new Date("2026-12-17T10:00:00.000Z"),
        },
      },
      memberId: "mem-of-user-new",
    });
    expect(writtenMembers).toEqual([
      { organizationId: ORG_A, userId: "user-new", role: "member" },
    ]);
    expect(events).toEqual([]);
  });

  it("outside withInviteSignup the email stays unverified", async () => {
    const result = await userCreateBefore(
      newUserFields,
      endpointContext("/sign-up/email", {
        email: "new@example.com",
        invitationId: LINK_A,
      }),
    );

    expect([
      undefined,
      {
        data: {
          email: "new@example.com",
          name: "Nowy",
          emailVerified: false,
          image: null,
          createdAt: new Date("2026-12-17T10:00:00.000Z"),
          updatedAt: new Date("2026-12-17T10:00:00.000Z"),
        },
      },
    ]).toContainEqual(result);
  });
});
