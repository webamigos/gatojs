import { testId } from "@/test/ids";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPrisma,
  mockEnv,
  signedUp,
  created,
  invitationAccepted,
  memberAdded,
  timeline,
} = vi.hoisted(() => ({
  mockPrisma: {
    invitation: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    organization: { findFirst: vi.fn(), create: vi.fn() },
    member: { create: vi.fn(), findFirst: vi.fn() },
    user: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    account: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: true,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
  signedUp: [] as unknown[],
  created: [] as unknown[],
  invitationAccepted: [] as unknown[],
  memberAdded: [] as unknown[],
  timeline: [] as string[],
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  gatoConfig: {},
  authPlugins: [],
  auditSinks: [],
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleEvents: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "auth.signed-up": {
          id: "probe.signed-up",
          run: (event: unknown) => {
            timeline.push("auth.signed-up");
            signedUp.push(event);
          },
        },
        "organizations.created": {
          id: "probe.created",
          run: (event: unknown) => {
            timeline.push("organizations.created");
            created.push(event);
          },
        },
        "users.invitation-accepted": {
          id: "probe.invitation-accepted",
          run: (event: unknown) => {
            timeline.push("users.invitation-accepted");
            invitationAccepted.push(event);
          },
        },
        "organizations.member-added": {
          id: "probe.member-added",
          run: (event: unknown) => {
            timeline.push("organizations.member-added");
            memberAdded.push(event);
          },
        },
      },
    },
  ],
}));

import { auth } from "../index";
import { withInviteSignup } from "../invite-signup-scope";
import { rememberSignupMembership } from "../signup-membership-context";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const JAN_LINK_VALUE =
  "ec2dfb47-f6d2-8fbb-ab65-938165a73131_XMCh-vAO5hEgGE5XIOxI_hpRn4JbBa1TPChgQF9gzAY";
const EWA_LINK_VALUE =
  "ec2dfb47-f6d2-8fbb-ab65-938165a73131_Xm1I76uU_BVWMHt4sM-Ukv74QrG5csOfk-nv3MTGiCc";

const INVITATION = {
  id: testId("inv-1"),
  organizationId: "org-invited",
  role: "admin",
};

function invitationPending(): void {
  mockPrisma.invitation.findFirst.mockResolvedValue(INVITATION);
  mockPrisma.invitation.findMany.mockResolvedValue([
    { ...INVITATION, createdAt: new Date("2026-11-20T00:00:00.000Z") },
  ]);
}

const signupBody = {
  name: "Jan",
  email: "jan@example.com",
  password: "password123",
};

type AfterUserCreate = NonNullable<
  NonNullable<
    NonNullable<
      NonNullable<typeof auth.options.databaseHooks>["user"]
    >["create"]
  >["after"]
>;

const createdUser = {
  id: "user-direct",
  email: "direct@example.com",
  name: "Direct",
  emailVerified: false,
  createdAt: new Date("2026-11-26T00:00:00.000Z"),
  updatedAt: new Date("2026-11-26T00:00:00.000Z"),
} as Parameters<AfterUserCreate>[0];

type BeforeUserCreate = NonNullable<
  NonNullable<
    NonNullable<
      NonNullable<typeof auth.options.databaseHooks>["user"]
    >["create"]
  >["before"]
>;

function beforeUserCreate(): BeforeUserCreate {
  const before = auth.options.databaseHooks?.user?.create?.before;
  if (!before) {
    throw new Error("databaseHooks.user.create.before is missing");
  }
  return before;
}

function createdUserData(): Record<string, unknown>[] {
  return mockPrisma.user.create.mock.calls.map(
    ([args]) => (args as { data: Record<string, unknown> }).data,
  );
}

function afterUserCreate(): AfterUserCreate {
  const after = auth.options.databaseHooks?.user?.create?.after;
  if (!after) {
    throw new Error("databaseHooks.user.create.after is missing");
  }
  return after;
}

function contextWith(
  membership: Parameters<typeof rememberSignupMembership>[1],
): Parameters<AfterUserCreate>[1] {
  const context = { path: "/sign-up/email" };
  rememberSignupMembership(context, membership);
  return context as unknown as Parameters<AfterUserCreate>[1];
}

function stubUserPersistence() {
  mockPrisma.user.findFirst.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue(null);
  mockPrisma.user.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      id: "user-new",
    }),
  );
  mockPrisma.account.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      ...data,
      id: "acc-new",
    }),
  );
  mockPrisma.organization.create.mockResolvedValue({
    id: "org-new",
    slug: "jan-organizacja-abcd1234",
  });
  mockPrisma.member.create.mockImplementation(
    (args: { data: { userId: string } }) => ({
      ...args,
      id: `mem-of-${args.data.userId}`,
    }),
  );
  mockPrisma.invitation.update.mockImplementation((args: unknown) => ({
    ...(args as object),
    id: "inv-updated",
  }));
  mockPrisma.$transaction.mockImplementation(async (ops: unknown) =>
    Array.isArray(ops) ? ops : undefined,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mockEnv.AUTH_PUBLIC_SIGNUP = true;
  mockEnv.MULTI_ORG = false;
  signedUp.length = 0;
  created.length = 0;
  invitationAccepted.length = 0;
  memberAdded.length = 0;
  timeline.length = 0;
  stubUserPersistence();
  mockPrisma.invitation.findMany.mockResolvedValue([]);
});

describe("databaseHooks.user.create.after: auth.signed-up", () => {
  it("joining the only organization emits one auth.signed-up for that organization with the new user as actor", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });

    await auth.api.signUpEmail({ body: signupBody });

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-only",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-new", email: "jan@example.com" },
      },
    ]);
    expect(created).toEqual([]);
  });

  it("joining the only organization emits organizations.member-added with the joined member id and role member after auth.signed-up, without users.invitation-accepted", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });

    await auth.api.signUpEmail({ body: signupBody });

    expect(memberAdded).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: "org-only",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: "mem-of-user-new",
          userId: "user-new",
          role: "member",
        },
      },
    ]);
    expect(invitationAccepted).toEqual([]);
    expect(timeline).toEqual(["auth.signed-up", "organizations.member-added"]);
  });

  it("signing up with an invitation emits auth.signed-up, users.invitation-accepted and organizations.member-added in that order", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        invitationId: JAN_LINK_VALUE,
      } as typeof signupBody,
    });

    expect(timeline).toEqual([
      "auth.signed-up",
      "users.invitation-accepted",
      "organizations.member-added",
    ]);
    expect(invitationAccepted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invitation-accepted",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: testId("inv-1"), userId: "user-new" },
      },
    ]);
    expect(memberAdded).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: "mem-of-user-new",
          userId: "user-new",
          role: "admin",
        },
      },
    ]);
  });

  it("signing up with an invitation emits auth.signed-up for the invitation's organization", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        invitationId: JAN_LINK_VALUE,
      } as typeof signupBody,
    });

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-new", email: "jan@example.com" },
      },
    ]);
  });

  it("MULTI_ORG=true emits organizations.created and then auth.signed-up for the new organization", async () => {
    mockEnv.MULTI_ORG = true;

    await auth.api.signUpEmail({ body: signupBody });

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-new",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-new", email: "jan@example.com" },
      },
    ]);
    expect(created).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.created",
        scope: "organization",
        organizationId: "org-new",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          name: "Jan — organizacja",
          slug: "jan-organizacja-abcd1234",
          ownerUserId: "user-new",
        },
      },
    ]);
    expect(timeline).toEqual(["organizations.created", "auth.signed-up"]);
    expect(memberAdded).toEqual([]);
    expect(invitationAccepted).toEqual([]);
  });

  it("a user created by admin createUser has no membership and emits nothing", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });

    await auth.api.createUser({
      body: {
        name: "Ewa",
        email: "ewa@example.com",
        password: "password123",
      },
    });

    expect(signedUp).toEqual([]);
    expect(created).toEqual([]);
    expect(timeline).toEqual([]);
  });

  it("a failing membership write when joining the only organization emits no auth.signed-up", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });
    mockPrisma.member.create.mockRejectedValue(new Error("db down"));

    await auth.api.signUpEmail({ body: signupBody }).catch(() => undefined);

    expect(mockPrisma.member.create).toHaveBeenCalledTimes(1);
    expect(signedUp).toEqual([]);
    expect(timeline).toEqual([]);
  });

  it("a failing membership transaction when joining by invitation emits no auth.signed-up", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();
    mockPrisma.$transaction.mockRejectedValue(new Error("db down"));

    await auth.api
      .signUpEmail({
        body: {
          ...signupBody,
          invitationId: JAN_LINK_VALUE,
        } as typeof signupBody,
      })
      .catch(() => undefined);

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(signedUp).toEqual([]);
    expect(invitationAccepted).toEqual([]);
    expect(memberAdded).toEqual([]);
    expect(timeline).toEqual([]);
  });

  it("a failing organization create on MULTI_ORG=true emits neither organizations.created nor auth.signed-up", async () => {
    mockEnv.MULTI_ORG = true;
    mockPrisma.organization.create.mockRejectedValue(new Error("db down"));

    await auth.api.signUpEmail({ body: signupBody }).catch(() => undefined);

    expect(mockPrisma.organization.create).toHaveBeenCalledTimes(1);
    expect(created).toEqual([]);
    expect(signedUp).toEqual([]);
  });

  it("the hook called with a join membership in the context emits auth.signed-up with the membership organization", async () => {
    await afterUserCreate()(
      createdUser,
      contextWith({
        action: "join",
        organizationId: "org-7",
        role: "member",
      }),
    );

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-7",
        actorUserId: "user-direct",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-direct", email: "direct@example.com" },
      },
    ]);
    expect(memberAdded).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: "org-7",
        actorUserId: "user-direct",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: "mem-of-user-direct",
          userId: "user-direct",
          role: "member",
        },
      },
    ]);
    expect(invitationAccepted).toEqual([]);
  });

  it("the hook called with a join membership carrying an invitation emits users.invitation-accepted with the membership's invitation id", async () => {
    await afterUserCreate()(
      createdUser,
      contextWith({
        action: "join",
        organizationId: "org-7",
        role: "owner",
        invitationId: testId("inv-77"),
      }),
    );

    expect(timeline).toEqual([
      "auth.signed-up",
      "users.invitation-accepted",
      "organizations.member-added",
    ]);
    expect(invitationAccepted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invitation-accepted",
        scope: "organization",
        organizationId: "org-7",
        actorUserId: "user-direct",
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: testId("inv-77"), userId: "user-direct" },
      },
    ]);
    expect(memberAdded).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: "org-7",
        actorUserId: "user-direct",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: "mem-of-user-direct",
          userId: "user-direct",
          role: "owner",
        },
      },
    ]);
  });

  it("the hook called without a context emits nothing", async () => {
    await afterUserCreate()(createdUser, null);

    expect(timeline).toEqual([]);
    expect(signedUp).toEqual([]);
    expect(mockPrisma.member.create).not.toHaveBeenCalled();
  });

  it("the hook called with a context without a membership emits nothing", async () => {
    await afterUserCreate()(
      createdUser,
      {} as unknown as Parameters<AfterUserCreate>[1],
    );

    expect(signedUp).toEqual([]);
    expect(timeline).toEqual([]);
  });
});

describe("databaseHooks.user.create.after: admin invite scope", () => {
  it("a sign-up inside withInviteSignup emits no auth.signed-up and still creates the invitation's membership", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await withInviteSignup(() =>
      auth.api.signUpEmail({
        body: {
          ...signupBody,
          invitationId: testId("inv-1"),
        } as typeof signupBody,
      }),
    );

    expect(signedUp).toEqual([]);
    expect(created).toEqual([]);
    expect(invitationAccepted).toEqual([]);
    expect(memberAdded).toEqual([]);
    expect(timeline).toEqual([]);
    expect(mockPrisma.member.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.member.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-new",
        organizationId: "org-invited",
        role: "admin",
      }),
    });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it("the hook called directly inside withInviteSignup with a join membership emits nothing and still writes the membership", async () => {
    await withInviteSignup(() =>
      afterUserCreate()(
        createdUser,
        contextWith({
          action: "join",
          organizationId: "org-7",
          role: "member",
        }),
      ),
    );

    expect(signedUp).toEqual([]);
    expect(timeline).toEqual([]);
    expect(mockPrisma.member.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.member.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-direct",
        organizationId: "org-7",
        role: "member",
      }),
    });
  });

  it("a sign-up by invitation inside withInviteSignup resolves the created member's id as the outcome's memberId and emits nothing", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();
    mockPrisma.member.create.mockImplementation(
      (args: { data: { userId: string } }) => ({ ...args, id: "mem-9" }),
    );

    const outcome = await withInviteSignup(() =>
      auth.api.signUpEmail({
        body: {
          ...signupBody,
          invitationId: testId("inv-1"),
        } as typeof signupBody,
      }),
    );

    expect(outcome.memberId).toBe("mem-9");
    expect(outcome.result.user.id).toBe("user-new");
    expect(timeline).toEqual([]);
    expect(signedUp).toEqual([]);
    expect(invitationAccepted).toEqual([]);
    expect(memberAdded).toEqual([]);
  });

  it("the hook called directly inside withInviteSignup with a join membership records the written member's id", async () => {
    const outcome = await withInviteSignup(async () => {
      await afterUserCreate()(
        createdUser,
        contextWith({
          action: "join",
          organizationId: "org-7",
          role: "member",
        }),
      );
      return "done";
    });

    expect(outcome).toEqual({ result: "done", memberId: "mem-of-user-direct" });
    expect(timeline).toEqual([]);
  });

  it("a sign-up creating a new organization inside withInviteSignup on MULTI_ORG=true resolves memberId null", async () => {
    mockEnv.MULTI_ORG = true;

    const outcome = await withInviteSignup(() =>
      auth.api.signUpEmail({ body: signupBody }),
    );

    expect(outcome.memberId).toBeNull();
    expect(mockPrisma.organization.create).toHaveBeenCalledTimes(1);
    expect(signedUp).toEqual([]);
    expect(memberAdded).toEqual([]);
  });

  it("a public sign-up joining the only organization outside any scope leaves a later invite scope with memberId null", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });
    await auth.api.signUpEmail({ body: signupBody });

    const outcome = await withInviteSignup(async () => "later");

    expect(outcome).toEqual({ result: "later", memberId: null });
    expect(timeline).toEqual(["auth.signed-up", "organizations.member-added"]);
  });

  it("an invite scope running concurrently with a public sign-up records only the invited user's member id", async () => {
    invitationPending();
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });
    mockPrisma.user.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        id: data.email === "ewa@example.com" ? "user-ewa" : "user-new",
      }),
    );

    const [invited] = await Promise.all([
      withInviteSignup(() =>
        auth.api.signUpEmail({
          body: {
            ...signupBody,
            invitationId: testId("inv-1"),
          } as typeof signupBody,
        }),
      ),
      auth.api.signUpEmail({
        body: { ...signupBody, name: "Ewa", email: "ewa@example.com" },
      }),
    ]);

    expect(invited.memberId).toBe("mem-of-user-new");
    expect(invited.result.user.id).toBe("user-new");
  });

  it("a public sign-up after a finished invite scope emits auth.signed-up again", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();
    await withInviteSignup(() =>
      auth.api.signUpEmail({
        body: {
          ...signupBody,
          invitationId: testId("inv-1"),
        } as typeof signupBody,
      }),
    );

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        email: "ewa@example.com",
        invitationId: EWA_LINK_VALUE,
      } as typeof signupBody,
    });

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-new", email: "ewa@example.com" },
      },
    ]);
    expect(timeline).toEqual([
      "auth.signed-up",
      "users.invitation-accepted",
      "organizations.member-added",
    ]);
    expect(invitationAccepted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invitation-accepted",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: testId("inv-1"), userId: "user-new" },
      },
    ]);
  });

  it("a public sign-up running concurrently with an invite scope still emits its own auth.signed-up", async () => {
    invitationPending();
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });
    mockPrisma.user.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        ...data,
        id: data.email === "ewa@example.com" ? "user-ewa" : "user-new",
      }),
    );

    await Promise.all([
      withInviteSignup(() =>
        auth.api.signUpEmail({
          body: {
            ...signupBody,
            invitationId: testId("inv-1"),
          } as typeof signupBody,
        }),
      ),
      auth.api.signUpEmail({
        body: { ...signupBody, name: "Ewa", email: "ewa@example.com" },
      }),
    ]);

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-only",
        actorUserId: "user-ewa",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-ewa", email: "ewa@example.com" },
      },
    ]);
    expect(memberAdded).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: "org-only",
        actorUserId: "user-ewa",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: "mem-of-user-ewa",
          userId: "user-ewa",
          role: "member",
        },
      },
    ]);
    expect(invitationAccepted).toEqual([]);
  });

  it("a public sign-up with forged inviteSignup, adminInvite and isInviteSignup body fields still emits one auth.signed-up", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        inviteSignup: true,
        adminInvite: true,
        isInviteSignup: true,
      } as typeof signupBody,
    });

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-only",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-new", email: "jan@example.com" },
      },
    ]);
    expect(timeline).toEqual(["auth.signed-up", "organizations.member-added"]);
  });

  it("a public sign-up by invitation with forged marker fields in the body still emits auth.signed-up for the invitation's organization", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        invitationId: JAN_LINK_VALUE,
        inviteSignup: true,
        adminInvite: "true",
        isInviteSignup: "1",
      } as typeof signupBody,
    });

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-new", email: "jan@example.com" },
      },
    ]);
    expect(timeline).toEqual([
      "auth.signed-up",
      "users.invitation-accepted",
      "organizations.member-added",
    ]);
    expect(invitationAccepted).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invitation-accepted",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: testId("inv-1"), userId: "user-new" },
      },
    ]);
    expect(memberAdded).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-added",
        scope: "organization",
        organizationId: "org-invited",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: "mem-of-user-new",
          userId: "user-new",
          role: "admin",
        },
      },
    ]);
  });

  it("a public sign-up with forged marker headers still emits one auth.signed-up", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });

    await auth.api.signUpEmail({
      body: signupBody,
      headers: new Headers({
        "x-invite-signup": "true",
        "x-admin-invite": "true",
        "invite-signup": "1",
      }),
    });

    expect(signedUp).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "auth.signed-up",
        scope: "organization",
        organizationId: "org-only",
        actorUserId: "user-new",
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: "user-new", email: "jan@example.com" },
      },
    ]);
    expect(timeline).toEqual(["auth.signed-up", "organizations.member-added"]);
  });

  it("a public sign-up by invitation with forged marker headers still emits the three sign-up events", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        invitationId: JAN_LINK_VALUE,
      } as typeof signupBody,
      headers: new Headers({
        "x-invite-signup": "true",
        "x-admin-invite": "true",
        "invite-signup": "1",
      }),
    });

    expect(timeline).toEqual([
      "auth.signed-up",
      "users.invitation-accepted",
      "organizations.member-added",
    ]);
  });
});

const unverifiedUser = {
  email: "jan@example.com",
  name: "Jan",
  emailVerified: false,
  image: null,
  createdAt: new Date("2026-11-26T00:00:00.000Z"),
  updatedAt: new Date("2026-11-26T00:00:00.000Z"),
} as unknown as Parameters<BeforeUserCreate>[0];

function invitedSignupContext(): Parameters<BeforeUserCreate>[1] {
  return {
    path: "/sign-up/email",
    body: { ...signupBody, invitationId: JAN_LINK_VALUE },
  } as unknown as Parameters<BeforeUserCreate>[1];
}

describe("databaseHooks.user.create.before: email verified only for an admin invite", () => {
  beforeEach(() => {
    invitationPending();
  });

  it("the hook called without a context refuses the sign-up even inside withInviteSignup", async () => {
    await expect(
      withInviteSignup(async () => beforeUserCreate()(unverifiedUser, null)),
    ).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "SIGNUP_DISABLED", message: "Sign-up is disabled" },
    });
  });

  it("the hook called inside withInviteSignup returns the same user fields with emailVerified: true", async () => {
    const { result } = await withInviteSignup(async () =>
      beforeUserCreate()(unverifiedUser, invitedSignupContext()),
    );

    expect(result).toEqual({
      data: {
        email: "jan@example.com",
        name: "Jan",
        emailVerified: true,
        image: null,
        createdAt: new Date("2026-11-26T00:00:00.000Z"),
        updatedAt: new Date("2026-11-26T00:00:00.000Z"),
      },
    });
  });

  it("the hook called outside withInviteSignup does not mark the user verified", async () => {
    const result = await beforeUserCreate()(
      unverifiedUser,
      invitedSignupContext(),
    );

    expect([
      undefined,
      {
        data: {
          email: "jan@example.com",
          name: "Jan",
          emailVerified: false,
          image: null,
          createdAt: new Date("2026-11-26T00:00:00.000Z"),
          updatedAt: new Date("2026-11-26T00:00:00.000Z"),
        },
      },
    ]).toContainEqual(result);
  });

  it("the hook called after a finished invite scope does not mark the user verified", async () => {
    await withInviteSignup(async () =>
      beforeUserCreate()(unverifiedUser, invitedSignupContext()),
    );

    const result = await beforeUserCreate()(
      unverifiedUser,
      invitedSignupContext(),
    );

    expect([
      undefined,
      {
        data: {
          email: "jan@example.com",
          name: "Jan",
          emailVerified: false,
          image: null,
          createdAt: new Date("2026-11-26T00:00:00.000Z"),
          updatedAt: new Date("2026-11-26T00:00:00.000Z"),
        },
      },
    ]).toContainEqual(result);
  });

  it("signUpEmail inside withInviteSignup creates the user with emailVerified: true and the given email and name", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await withInviteSignup(() =>
      auth.api.signUpEmail({
        body: {
          ...signupBody,
          invitationId: testId("inv-1"),
        } as typeof signupBody,
      }),
    );

    expect(createdUserData()).toEqual([
      expect.objectContaining({
        email: "jan@example.com",
        name: "Jan",
        emailVerified: true,
      }),
    ]);
  });

  it("a public signUpEmail creates the user with emailVerified: false", async () => {
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });

    await auth.api.signUpEmail({ body: signupBody });

    expect(createdUserData()).toEqual([
      expect.objectContaining({
        email: "jan@example.com",
        emailVerified: false,
      }),
    ]);
  });

  it("a public signUpEmail with an invitation creates the user with emailVerified: false", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        invitationId: JAN_LINK_VALUE,
      } as typeof signupBody,
    });

    expect(createdUserData()).toEqual([
      expect.objectContaining({
        email: "jan@example.com",
        emailVerified: false,
      }),
    ]);
  });

  it("a public signUpEmail with forged emailVerified, inviteSignup and isInviteSignup body fields and an x-invite-signup header creates the user with emailVerified: false", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    invitationPending();

    await auth.api.signUpEmail({
      body: {
        ...signupBody,
        invitationId: JAN_LINK_VALUE,
        emailVerified: true,
        inviteSignup: true,
        isInviteSignup: true,
      } as typeof signupBody,
      headers: new Headers({ "x-invite-signup": "1" }),
    });

    expect(createdUserData()).toEqual([
      expect.objectContaining({
        email: "jan@example.com",
        emailVerified: false,
      }),
    ]);
  });

  it("a public signUpEmail with an invitation needs the link value", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = true;

    await expect(
      auth.api.signUpEmail({
        body: {
          ...signupBody,
          invitationId: testId("inv-1"),
          emailVerified: true,
          inviteSignup: true,
          isInviteSignup: true,
        } as typeof signupBody,
        headers: new Headers({ "x-invite-signup": "1" }),
      }),
    ).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "INVITATION_INVALID" },
    });
    expect(createdUserData()).toEqual([]);
  });

  it("signUpEmail with an invitation needs the link value after a finished invite scope", async () => {
    await withInviteSignup(async () =>
      beforeUserCreate()(unverifiedUser, invitedSignupContext()),
    );

    await expect(
      auth.api.signUpEmail({
        body: {
          ...signupBody,
          invitationId: testId("inv-1"),
        } as typeof signupBody,
      }),
    ).rejects.toMatchObject({ body: { code: "INVITATION_INVALID" } });
    expect(createdUserData()).toEqual([]);
  });

  it("a public signUpEmail running concurrently with an invite scope stays unverified while the invited user is verified", async () => {
    invitationPending();
    mockPrisma.organization.findFirst.mockResolvedValue({ id: "org-only" });

    await Promise.all([
      withInviteSignup(() =>
        auth.api.signUpEmail({
          body: {
            ...signupBody,
            invitationId: testId("inv-1"),
          } as typeof signupBody,
        }),
      ),
      auth.api.signUpEmail({
        body: { ...signupBody, name: "Ewa", email: "ewa@example.com" },
      }),
    ]);

    const byEmail = Object.fromEntries(
      createdUserData().map((data) => [data.email, data.emailVerified]),
    );
    expect(byEmail).toEqual({
      "jan@example.com": true,
      "ewa@example.com": false,
    });
  });
});
