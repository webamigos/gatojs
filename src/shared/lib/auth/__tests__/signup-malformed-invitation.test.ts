import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv } = vi.hoisted(() => ({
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
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
  },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));

import { auth } from "../index";

const ORIGIN = "http://localhost:3000";

const signupBody = {
  name: "Jan",
  email: "jan@example.com",
  password: "password123",
  invitationId: "x",
};

function postSignup(body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("sign-up with a malformed invitation id", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    mockEnv.MULTI_ORG = false;
    mockPrisma.invitation.findFirst.mockRejectedValue(
      new Error('invalid input syntax for type uuid: "x"'),
    );
    mockPrisma.invitation.findMany.mockResolvedValue([]);
    mockPrisma.organization.findFirst.mockResolvedValue({
      id: "719a194e-52a8-8262-83d5-f2cd1349ae54",
    });
  });

  it('AUTH_PUBLIC_SIGNUP=false and invitationId "x" → 403 invalid invitation, not 500', async () => {
    const response = await postSignup(signupBody);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "INVITATION_INVALID",
      message: "The invitation is invalid or has expired",
    });
    expect(mockPrisma.invitation.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'AUTH_PUBLIC_SIGNUP=true, MULTI_ORG=%s and invitationId "x" → 403 invalid invitation, not 500',
    async (multiOrg) => {
      mockEnv.AUTH_PUBLIC_SIGNUP = true;
      mockEnv.MULTI_ORG = multiOrg;

      const response = await postSignup(signupBody);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        code: "INVITATION_INVALID",
        message: "The invitation is invalid or has expired",
      });
      expect(mockPrisma.invitation.findFirst).not.toHaveBeenCalled();
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
    },
  );
});
