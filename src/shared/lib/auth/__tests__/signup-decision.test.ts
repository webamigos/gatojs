import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, projectLocales } = vi.hoisted(() => ({
  mockPrisma: {
    invitation: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    organization: { findFirst: vi.fn(), create: vi.fn() },
    member: { create: vi.fn(), findFirst: vi.fn() },
    user: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
  projectLocales: { defaultLocale: "pl" as "pl" | "en" },
}));

vi.mock("@/env", () => ({ env: { BETTER_AUTH_SECRET: "s".repeat(48) } }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleCommandHooks: [],
}));
vi.mock("@/i18n/locales.generated", () => ({
  locales: ["pl", "en"],
  get defaultLocale() {
    return projectLocales.defaultLocale;
  },
}));

import { decideSignup } from "../signup-decision";

const NOW = new Date("2026-12-17T10:00:00.000Z");
const ORG_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORG_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ORG_OLDEST = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const INV_A_ID = "11111111-1111-4111-8111-111111111111";
const INV_B_ID = "22222222-2222-4222-8222-222222222222";
const INV_OTHER_ID = "33333333-3333-4333-8333-333333333333";
const INV_HEX_ID = "abcdef01-2345-4678-9abc-def012345678";
const PROOF_A = "pw32oyYbq5M8nr1bWOFfR880J6yUlOi6OIADzjHUP-0";
const PROOF_B = "HjUcZ8vsvFG1Sz2nSxQOfCTU-y19m8IEkHBfjlFO49w";
const PROOF_HEX = "65gZYS38ZgnQ3UoxKB3N3dlc8C4D-BwiKEBKMbXu4mA";
const PROOF_A_OF_EVE = "Z6QFFKf0SEQ2IiXmDmpXcIF9aVEyJuCbFtBhwZJXkno";
const LINK_A = `${INV_A_ID}_${PROOF_A}`;
const LINK_B = `${INV_B_ID}_${PROOF_B}`;

type InvitationRow = {
  id: string;
  organizationId: string;
  email: string;
  role: string;
  status: string;
  expiresAt: Date;
  createdAt: Date;
};

const INV_A: InvitationRow = {
  id: INV_A_ID,
  organizationId: ORG_A,
  email: "new@example.com",
  role: "member",
  status: "pending",
  expiresAt: new Date("2026-12-24T00:00:00.000Z"),
  createdAt: new Date("2026-12-10T00:00:00.000Z"),
};

const INV_B: InvitationRow = {
  id: INV_B_ID,
  organizationId: ORG_B,
  email: "new@example.com",
  role: "admin",
  status: "pending",
  expiresAt: new Date("2026-12-24T00:00:00.000Z"),
  createdAt: new Date("2026-12-12T00:00:00.000Z"),
};

const INV_OTHER: InvitationRow = {
  id: INV_OTHER_ID,
  organizationId: ORG_A,
  email: "other@example.com",
  role: "member",
  status: "pending",
  expiresAt: new Date("2026-12-24T00:00:00.000Z"),
  createdAt: new Date("2026-12-11T00:00:00.000Z"),
};

const INV_HEX: InvitationRow = {
  ...INV_A,
  id: INV_HEX_ID,
};

const SIGNUP_DISABLED = {
  status: "FORBIDDEN",
  body: { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" },
};

const INVITATION_INVALID = {
  status: "FORBIDDEN",
  body: {
    code: "INVITATION_INVALID",
    message: "The invitation is invalid or has expired",
  },
};

const NO_PRISMA = new Error("no Prisma call is expected here");

function invitationsInDatabase(candidates: InvitationRow[]): void {
  const stored = [...candidates, INV_OTHER];
  mockPrisma.invitation.findMany.mockResolvedValue(candidates);
  mockPrisma.invitation.findFirst.mockImplementation(
    async (args: { where: { id?: string } }) =>
      stored.find((row) => row.id === args.where.id) ?? null,
  );
}

function refuseEveryPrismaCall(): void {
  const { $transaction, ...delegates } = mockPrisma;
  $transaction.mockRejectedValue(NO_PRISMA);
  for (const delegate of Object.values(delegates)) {
    for (const method of Object.values(delegate)) {
      method.mockRejectedValue(NO_PRISMA);
    }
  }
}

const verifiedNew = {
  email: "new@example.com",
  name: "Nowy",
  emailVerified: true,
};
const unverifiedNew = { ...verifiedNew, emailVerified: false };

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
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  projectLocales.defaultLocale = "pl";
  invitationsInDatabase([]);
  mockPrisma.organization.findFirst.mockResolvedValue({ id: ORG_OLDEST });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("decideSignup: OAuth hint from the server-side OAuth state", () => {
  it("invite-only, /callback/google, verified email, server hint INV_B, candidates [INV_A, INV_B] → joins ORG_B as admin through INV_B", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/callback/google",
      user: verifiedNew,
      body: undefined,
      oauthServerContext: { invitationId: INV_B_ID },
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_B,
        role: "admin",
        invitationId: INV_B_ID,
      },
    });
  });

  it.each([["not-a-uuid"], [42], [null], [{ id: INV_B_ID }]])(
    "invite-only, /callback/google, server hint %j is ignored → joins ORG_A through the oldest invitation INV_A",
    async (hint) => {
      invitationsInDatabase([INV_A, INV_B]);

      const decision = await decideSignup({
        path: "/callback/google",
        user: verifiedNew,
        body: undefined,
        oauthServerContext: { invitationId: hint },
        publicSignup: false,
        multiOrg: false,
      });

      expect(decision).toEqual({
        kind: "proceed",
        membership: {
          action: "join",
          organizationId: ORG_A,
          role: "member",
          invitationId: INV_A_ID,
        },
      });
    },
  );

  it("invite-only, /callback/google, an invitationId in the request body is not a hint → joins ORG_A through INV_A", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/callback/google",
      user: verifiedNew,
      body: { invitationId: INV_B_ID },
      oauthServerContext: null,
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_A,
        role: "member",
        invitationId: INV_A_ID,
      },
    });
  });

  it("invite-only, /callback/google, server hint INV_OTHER for another email → not trusted, joins ORG_A through INV_A", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/callback/google",
      user: verifiedNew,
      body: undefined,
      oauthServerContext: { invitationId: INV_OTHER_ID },
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_A,
        role: "member",
        invitationId: INV_A_ID,
      },
    });
  });
});

describe("decideSignup: refusals on OAuth paths", () => {
  it("invite-only, /callback/google, verified email without any pending invitation → SIGNUP_DISABLED", async () => {
    const error = await rejection(
      decideSignup({
        path: "/callback/google",
        user: verifiedNew,
        body: undefined,
        oauthServerContext: { invitationId: INV_A_ID },
        publicSignup: false,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });

  it("asks only for pending, unexpired invitations of the email, case-insensitive, oldest first", async () => {
    await rejection(
      decideSignup({
        path: "/callback/google",
        user: { ...verifiedNew, email: "New@Example.com" },
        body: undefined,
        oauthServerContext: null,
        publicSignup: false,
        multiOrg: false,
      }),
    );

    expect(mockPrisma.invitation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          email: { equals: "New@Example.com", mode: "insensitive" },
          status: "pending",
          expiresAt: { gt: new Date("2026-12-17T10:00:00.000Z") },
        },
        orderBy: { createdAt: "asc" },
      }),
    );
  });

  it("invite-only, /callback/google, unverified provider email with the link value of INV_A as server hint → joins ORG_A through INV_A", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/callback/google",
      user: unverifiedNew,
      body: undefined,
      oauthServerContext: { invitationId: LINK_A },
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_A,
        role: "member",
        invitationId: INV_A_ID,
      },
    });
  });

  it("invite-only, /callback/google, unverified provider email without a hint → SIGNUP_DISABLED even with pending invitations", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const error = await rejection(
      decideSignup({
        path: "/callback/google",
        user: unverifiedNew,
        body: undefined,
        oauthServerContext: null,
        publicSignup: false,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });

  it("invite-only, /callback/google, unverified provider email with a hint to another email's invitation → SIGNUP_DISABLED", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const error = await rejection(
      decideSignup({
        path: "/callback/google",
        user: unverifiedNew,
        body: undefined,
        oauthServerContext: { invitationId: INV_OTHER_ID },
        publicSignup: false,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });

  it("invite-only, /sign-in/social, verified email without any pending invitation → SIGNUP_DISABLED", async () => {
    const error = await rejection(
      decideSignup({
        path: "/sign-in/social",
        user: verifiedNew,
        body: { provider: "google", idToken: { token: "t" } },
        oauthServerContext: null,
        publicSignup: false,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });
});

describe("decideSignup: /sign-up/email", () => {
  it("invite-only, body with the link value of INV_A → joins ORG_A through INV_A", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/sign-up/email",
      user: unverifiedNew,
      body: { email: "new@example.com", invitationId: LINK_A },
      oauthServerContext: null,
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_A,
        role: "member",
        invitationId: INV_A_ID,
      },
    });
  });

  it("invite-only, body with the link value of INV_B → joins ORG_B through INV_B, not the oldest", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/sign-up/email",
      user: unverifiedNew,
      body: { email: "new@example.com", invitationId: LINK_B },
      oauthServerContext: null,
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_B,
        role: "admin",
        invitationId: INV_B_ID,
      },
    });
  });

  it("invite-only, body link value with an upper-case id → joins through that invitation", async () => {
    invitationsInDatabase([INV_HEX]);

    const decision = await decideSignup({
      path: "/sign-up/email",
      user: unverifiedNew,
      body: {
        email: "new@example.com",
        invitationId: `ABCDEF01-2345-4678-9ABC-DEF012345678_${PROOF_HEX}`,
      },
      oauthServerContext: null,
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_A,
        role: "member",
        invitationId: INV_HEX_ID,
      },
    });
  });

  it("invite-only, no invitationId → SIGNUP_DISABLED", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const error = await rejection(
      decideSignup({
        path: "/sign-up/email",
        user: unverifiedNew,
        body: { email: "new@example.com" },
        oauthServerContext: null,
        publicSignup: false,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });

  it("invite-only, an invitationId in the OAuth server context is not a hint on /sign-up/email → SIGNUP_DISABLED", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const error = await rejection(
      decideSignup({
        path: "/sign-up/email",
        user: unverifiedNew,
        body: { email: "new@example.com" },
        oauthServerContext: { invitationId: INV_A_ID },
        publicSignup: false,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject(SIGNUP_DISABLED);
  });

  it.each([false, true])(
    "publicSignup=%s, invitationId INV_OTHER of another email → INVITATION_INVALID",
    async (publicSignup) => {
      invitationsInDatabase([INV_A, INV_B]);

      const error = await rejection(
        decideSignup({
          path: "/sign-up/email",
          user: unverifiedNew,
          body: { email: "new@example.com", invitationId: INV_OTHER_ID },
          oauthServerContext: null,
          publicSignup,
          multiOrg: false,
        }),
      );

      expect(error).toMatchObject(INVITATION_INVALID);
    },
  );

  it.each([false, true])(
    'publicSignup=%s, malformed invitationId "x" → INVITATION_INVALID',
    async (publicSignup) => {
      invitationsInDatabase([INV_A, INV_B]);

      const error = await rejection(
        decideSignup({
          path: "/sign-up/email",
          user: unverifiedNew,
          body: { email: "new@example.com", invitationId: "x" },
          oauthServerContext: null,
          publicSignup,
          multiOrg: true,
        }),
      );

      expect(error).toMatchObject(INVITATION_INVALID);
    },
  );
});

describe("decideSignup: public sign-up and MULTI_ORG", () => {
  it("public, MULTI_ORG=true, /callback/google, name Ada, default locale pl → creates Ada — organizacja as owner", async () => {
    const decision = await decideSignup({
      path: "/callback/google",
      user: { email: "ada@example.com", name: "Ada", emailVerified: true },
      body: undefined,
      oauthServerContext: null,
      publicSignup: true,
      multiOrg: true,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "create",
        organizationName: "Ada — organizacja",
        role: "owner",
      },
    });
  });

  it("public, MULTI_ORG=true, empty provider name, email ada@example.com → names the organization from the email local part", async () => {
    const decision = await decideSignup({
      path: "/callback/google",
      user: { email: "ada@example.com", name: "", emailVerified: true },
      body: undefined,
      oauthServerContext: null,
      publicSignup: true,
      multiOrg: true,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "create",
        organizationName: "ada — organizacja",
        role: "owner",
      },
    });
  });

  it("public, MULTI_ORG=true, default locale en → Ada's organization", async () => {
    projectLocales.defaultLocale = "en";

    const decision = await decideSignup({
      path: "/callback/google",
      user: { email: "ada@example.com", name: "Ada", emailVerified: true },
      body: undefined,
      oauthServerContext: null,
      publicSignup: true,
      multiOrg: true,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "create",
        organizationName: "Ada's organization",
        role: "owner",
      },
    });
  });

  it("public, MULTI_ORG=false, /callback/google → joins the oldest organization as member", async () => {
    const decision = await decideSignup({
      path: "/callback/google",
      user: { email: "ada@example.com", name: "Ada", emailVerified: true },
      body: undefined,
      oauthServerContext: null,
      publicSignup: true,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_OLDEST,
        role: "member",
      },
    });
  });

  it("public, MULTI_ORG=false, no organization → APP_NOT_CONFIGURED", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue(null);

    const error = await rejection(
      decideSignup({
        path: "/callback/google",
        user: { email: "ada@example.com", name: "Ada", emailVerified: true },
        body: undefined,
        oauthServerContext: null,
        publicSignup: true,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject({
      status: "INTERNAL_SERVER_ERROR",
      body: {
        code: "APP_NOT_CONFIGURED",
        message: "The app is not configured: run npm run admin:create",
      },
    });
  });

  it.each([false, true])(
    "public, MULTI_ORG=%s, a pending invitation for the verified email wins → joins ORG_A through INV_A",
    async (multiOrg) => {
      invitationsInDatabase([INV_A]);

      const decision = await decideSignup({
        path: "/callback/google",
        user: verifiedNew,
        body: undefined,
        oauthServerContext: null,
        publicSignup: true,
        multiOrg,
      });

      expect(decision).toEqual({
        kind: "proceed",
        membership: {
          action: "join",
          organizationId: ORG_A,
          role: "member",
          invitationId: INV_A_ID,
        },
      });
    },
  );

  it("public, /sign-up/email, unverified, no hint → no invitation lookup and joins the oldest organization", async () => {
    mockPrisma.invitation.findMany.mockRejectedValue(NO_PRISMA);

    const decision = await decideSignup({
      path: "/sign-up/email",
      user: unverifiedNew,
      body: { email: "new@example.com" },
      oauthServerContext: null,
      publicSignup: true,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_OLDEST,
        role: "member",
      },
    });
    expect(mockPrisma.invitation.findMany).not.toHaveBeenCalled();
  });

  it("public, /sign-up/email, unverified with the link value of INV_A → joins ORG_A through INV_A", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/sign-up/email",
      user: unverifiedNew,
      body: { email: "new@example.com", invitationId: LINK_A },
      oauthServerContext: null,
      publicSignup: true,
      multiOrg: true,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_A,
        role: "member",
        invitationId: INV_A_ID,
      },
    });
  });

  it("public, /callback/google, unverified provider email without hint → no invitation lookup and joins the oldest organization", async () => {
    mockPrisma.invitation.findMany.mockRejectedValue(NO_PRISMA);

    const decision = await decideSignup({
      path: "/callback/google",
      user: unverifiedNew,
      body: undefined,
      oauthServerContext: null,
      publicSignup: true,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_OLDEST,
        role: "member",
      },
    });
  });
});

describe("decideSignup: an invitation counts for a verified address or a valid link value", () => {
  const UNPROVEN = [
    ["the bare id", INV_A_ID],
    ["the proof of another invitation", `${INV_A_ID}_${PROOF_B}`],
    ["the proof of another address", `${INV_A_ID}_${PROOF_A_OF_EVE}`],
  ];

  it.each(UNPROVEN)(
    "/sign-up/email needs the link value of the invitation, with %s → INVITATION_INVALID",
    async (_label, invitationId) => {
      invitationsInDatabase([INV_A, INV_B]);
      const signUp = (publicSignup: boolean) =>
        rejection(
          decideSignup({
            path: "/sign-up/email",
            user: unverifiedNew,
            body: { email: "new@example.com", invitationId },
            oauthServerContext: null,
            publicSignup,
            multiOrg: true,
          }),
        );

      expect(await signUp(false)).toMatchObject(INVITATION_INVALID);
      expect(await signUp(true)).toMatchObject(INVITATION_INVALID);
    },
  );

  it.each(UNPROVEN)(
    "invite-only, /callback/google needs a verified address or the link value, with %s → SIGNUP_DISABLED",
    async (_label, invitationId) => {
      invitationsInDatabase([INV_A, INV_B]);

      const error = await rejection(
        decideSignup({
          path: "/callback/google",
          user: unverifiedNew,
          body: undefined,
          oauthServerContext: { invitationId },
          publicSignup: false,
          multiOrg: false,
        }),
      );

      expect(error).toMatchObject(SIGNUP_DISABLED);
    },
  );

  it.each(UNPROVEN)(
    "public, /callback/google needs a verified address or the link value, with %s → joins the oldest organization",
    async (_label, invitationId) => {
      invitationsInDatabase([INV_A, INV_B]);

      const decision = await decideSignup({
        path: "/callback/google",
        user: unverifiedNew,
        body: undefined,
        oauthServerContext: { invitationId },
        publicSignup: true,
        multiOrg: false,
      });

      expect(decision).toEqual({
        kind: "proceed",
        membership: {
          action: "join",
          organizationId: ORG_OLDEST,
          role: "member",
        },
      });
    },
  );

  it.each([
    ["the link value of INV_B", LINK_B],
    ["the bare id of INV_B", INV_B_ID],
  ])(
    "invite-only, /callback/google, verified address with %s → joins ORG_B, not the oldest",
    async (_label, invitationId) => {
      invitationsInDatabase([INV_A, INV_B]);

      const decision = await decideSignup({
        path: "/callback/google",
        user: verifiedNew,
        body: undefined,
        oauthServerContext: { invitationId },
        publicSignup: false,
        multiOrg: false,
      });

      expect(decision).toEqual({
        kind: "proceed",
        membership: {
          action: "join",
          organizationId: ORG_B,
          role: "admin",
          invitationId: INV_B_ID,
        },
      });
    },
  );

  it("/magic-link/verify with the stored bare id of a verified address → joins ORG_B", async () => {
    invitationsInDatabase([INV_A, INV_B]);

    const decision = await decideSignup({
      path: "/magic-link/verify",
      user: verifiedNew,
      body: undefined,
      oauthServerContext: null,
      magicLinkInvitationId: INV_B_ID,
      publicSignup: false,
      multiOrg: false,
    });

    expect(decision).toEqual({
      kind: "proceed",
      membership: {
        action: "join",
        organizationId: ORG_B,
        role: "admin",
        invitationId: INV_B_ID,
      },
    });
  });

  it("a valid link value of an invitation that is no longer pending → INVITATION_INVALID", async () => {
    invitationsInDatabase([]);

    const error = await rejection(
      decideSignup({
        path: "/sign-up/email",
        user: unverifiedNew,
        body: { email: "new@example.com", invitationId: LINK_A },
        oauthServerContext: null,
        publicSignup: true,
        multiOrg: false,
      }),
    );

    expect(error).toMatchObject(INVITATION_INVALID);
  });
});

describe("decideSignup: admin-created users", () => {
  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    "/admin/create-user with publicSignup=%s and multiOrg=%s → exempt without any Prisma call",
    async (publicSignup, multiOrg) => {
      refuseEveryPrismaCall();

      const decision = await decideSignup({
        path: "/admin/create-user",
        user: unverifiedNew,
        body: { email: "new@example.com" },
        oauthServerContext: null,
        publicSignup,
        multiOrg,
      });

      expect(decision).toEqual({ kind: "exempt" });
    },
  );
});

describe("decideSignup: default deny for unlisted paths", () => {
  it.each([
    [undefined, false],
    [undefined, true],
    ["/sign-in/anonymous", false],
    ["/sign-in/anonymous", true],
    ["/admin/update-user", false],
    ["/admin/update-user", true],
    ["/admin/impersonate-user", true],
    ["/test/create-user", true],
    ["", true],
  ])(
    "path %j with publicSignup=%s → SIGNUP_DISABLED before any Prisma call",
    async (path, publicSignup) => {
      refuseEveryPrismaCall();

      const error = await rejection(
        decideSignup({
          path,
          user: verifiedNew,
          body: { email: "new@example.com", invitationId: INV_A_ID },
          oauthServerContext: { invitationId: INV_A_ID },
          publicSignup,
          multiOrg: true,
        }),
      );

      expect(error).toMatchObject(SIGNUP_DISABLED);
    },
  );
});
