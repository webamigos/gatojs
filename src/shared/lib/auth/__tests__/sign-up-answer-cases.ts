import { beforeEach, describe, expect, it } from "vitest";
import { auth } from "@/shared/lib/auth";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Password-123";
const NEW_EMAIL = "new@example.com";
const TAKEN_EMAIL = "taken@example.com";
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_WITH_MILLISECONDS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

interface AnsweredUser extends Record<string, unknown> {
  id: string;
  createdAt: string;
  updatedAt: string;
}

interface Answer {
  token: null;
  user: AnsweredUser;
}

const INVALID_NAME = {
  code: "INVALID_NAME",
  message:
    "The name must be 1 to 100 characters long and must not contain control characters.",
};
const INVALID_IMAGE = {
  code: "INVALID_IMAGE",
  message: "The image must be an https:// address of at most 2048 characters.",
};

const ADDRESSES = [
  ["a new address", NEW_EMAIL],
  ["a taken address", TAKEN_EMAIL],
] as const;

function signUp(body: Record<string, unknown>): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ name: "Ada", password: PASSWORD, ...body }),
    }),
  );
}

async function answerOf(body: Record<string, unknown>): Promise<Answer> {
  const response = await signUp(body);
  expect(response.status).toBe(200);
  return (await response.json()) as Answer;
}

async function storedState() {
  return {
    users: await prisma.user.findMany({ orderBy: { id: "asc" } }),
    accounts: await prisma.account.findMany({ orderBy: { id: "asc" } }),
    sessions: await prisma.session.findMany({ orderBy: { id: "asc" } }),
    factors: await prisma.twoFactor.findMany({ orderBy: { id: "asc" } }),
    members: await prisma.member.findMany({ orderBy: { id: "asc" } }),
    organizations: await prisma.organization.count(),
  };
}

export function describeSignUpAnswer({
  userKeys,
  fixedValues,
  received,
}: {
  userKeys: readonly string[];
  fixedValues: Readonly<Record<string, unknown>>;
  received: AnyDomainEvent[];
}): void {
  let takenId: string;
  let organizationId: string;

  beforeEach(async () => {
    await resetDatabase();
    const owner = await createUser({ email: "owner@example.com" });
    const taken = await createPasswordUser({
      email: TAKEN_EMAIL,
      password: "Other-password-1",
      factor: "on",
      role: "admin",
    });
    takenId = taken.id;
    await prisma.user.update({
      where: { id: takenId },
      data: {
        name: "Stored Name",
        image: "https://example.com/stored.png",
        banned: true,
        banReason: "stored reason",
        banExpires: new Date("2099-01-01T00:00:00.000Z"),
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
      },
    });
    const organization = await createOrganization({
      name: "Acme",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: owner.id, role: "owner" }],
    });
    organizationId = organization.id;
    await createSession({ userId: takenId, activeOrganizationId: null });
    received.length = 0;
  });

  describe.each(ADDRESSES)("the sign-up answer for %s", (_label, email) => {
    it("has no token and the default values of a user", async () => {
      expect(await answerOf({ email })).toStrictEqual({
        token: null,
        user: {
          ...fixedValues,
          name: "Ada",
          email,
          image: null,
          id: expect.stringMatching(UUID_V4),
          createdAt: expect.stringMatching(ISO_WITH_MILLISECONDS),
          updatedAt: expect.stringMatching(ISO_WITH_MILLISECONDS),
        },
      });
    });

    it("lists its fields in one order", async () => {
      const answer = await answerOf({ email });

      expect(Object.keys(answer)).toEqual(["token", "user"]);
      expect(Object.keys(answer.user)).toEqual(userKeys);
    });

    it("dates the user now", async () => {
      const before = Date.now();
      const { user } = await answerOf({ email });
      const after = Date.now();
      const createdAt = Date.parse(user.createdAt);
      const updatedAt = Date.parse(user.updatedAt);

      expect(createdAt).toBeGreaterThanOrEqual(before);
      expect(createdAt).toBeLessThanOrEqual(after);
      expect(updatedAt - createdAt).toBeGreaterThanOrEqual(0);
      expect(updatedAt - createdAt).toBeLessThan(50);
    });

    it("has the name without outer spaces", async () => {
      const { user } = await answerOf({ email, name: "  Ada  Lovelace " });

      expect(user.name).toBe("Ada  Lovelace");
    });

    it("has the address in lower case", async () => {
      const { user } = await answerOf({ email: email.toUpperCase() });

      expect(user.email).toBe(email);
    });

    it("has the image that was sent", async () => {
      const { user } = await answerOf({
        email,
        image: "https://example.com/ada.png",
      });

      expect(user.image).toBe("https://example.com/ada.png");
      expect(Object.keys(user)).toEqual(userKeys);
    });

    it("sends the content type as its only header", async () => {
      const response = await signUp({ email });

      expect([...response.headers.keys()]).toEqual(["content-type"]);
      expect(response.headers.getSetCookie()).toEqual([]);
    });

    it("keeps the default values when the body sets twoFactorEnabled, banned and id", async () => {
      const { user } = await answerOf({
        email,
        twoFactorEnabled: true,
        banned: true,
        id: "99999999-9999-4999-8999-999999999999",
      });

      expect(user).toMatchObject(fixedValues);
      expect(user.id).not.toBe("99999999-9999-4999-8999-999999999999");
      expect(Object.keys(user)).toEqual(userKeys);
    });

    it.each([
      [
        "a role",
        { role: "admin" },
        {
          message: "role is not allowed to be set",
          code: "FIELD_NOT_ALLOWED",
        },
      ],
      [
        "a ban reason",
        { banReason: "x" },
        {
          message: "banReason is not allowed to be set",
          code: "FIELD_NOT_ALLOWED",
        },
      ],
      [
        "a short password",
        { password: "x" },
        { message: "Password too short", code: "PASSWORD_TOO_SHORT" },
      ],
    ])("refuses %s in the body", async (_field, body, refusal) => {
      const response = await signUp({ email, ...body });

      expect(response.status).toBe(400);
      expect(await response.json()).toStrictEqual(refusal);
      expect([...response.headers.keys()]).toEqual(["content-type"]);
    });

    it.each([
      ["an empty name", { name: "" }, INVALID_NAME],
      ["a blank name", { name: "   " }, INVALID_NAME],
      ["a name of 101 characters", { name: "x".repeat(101) }, INVALID_NAME],
      ["a control character in the name", { name: "A\u0000B" }, INVALID_NAME],
      ["an empty image", { image: "" }, INVALID_IMAGE],
      [
        "an http:// image",
        { image: "http://example.com/ada.png" },
        INVALID_IMAGE,
      ],
    ])(
      "refuses %s and changes no stored data",
      async (_field, body, refusal) => {
        const before = await storedState();

        const response = await signUp({ email, ...body });

        expect(response.status).toBe(400);
        expect(await response.json()).toStrictEqual(refusal);
        expect([...response.headers.keys()]).toEqual(["content-type"]);
        expect(await storedState()).toEqual(before);
        expect(received).toEqual([]);
      },
    );

    it("accepts a name of 100 characters", async () => {
      const { user } = await answerOf({ email, name: "x".repeat(100) });

      expect(user.name).toBe("x".repeat(100));
      expect(Object.keys(user)).toEqual(userKeys);
    });

    it("needs the link value of an invitation, not its bare id", async () => {
      const { id } = await inviteTo(email);

      const response = await signUp({ email, invitationId: id });

      expect(response.status).toBe(403);
      expect(await response.json()).toStrictEqual({
        code: "INVITATION_INVALID",
        message: "The invitation is invalid or has expired",
      });
    });

    it("has the same fields with the link value of an invitation", async () => {
      const { linkValue } = await inviteTo(email);

      const { token, user } = await answerOf({
        email,
        invitationId: linkValue,
      });

      expect(token).toBeNull();
      expect(user).toMatchObject({ ...fixedValues, name: "Ada", email });
      expect(Object.keys(user)).toEqual(userKeys);
    });
  });

  async function inviteTo(
    email: string,
  ): Promise<{ id: string; linkValue: string }> {
    const { userId } = await prisma.member.findFirstOrThrow({
      where: { organizationId },
      select: { userId: true },
    });
    const { id } = await createInvitation({
      organizationId,
      inviterId: userId,
      email,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    return { id, linkValue: createInvitationLinkValue({ id, email }) };
  }

  describe("a sign-up with a taken address", () => {
    it("answers with a new id every time", async () => {
      const first = await answerOf({ email: TAKEN_EMAIL });
      const second = await answerOf({ email: TAKEN_EMAIL });

      expect(first.user.id).toMatch(UUID_V4);
      expect(second.user.id).toMatch(UUID_V4);
      expect(first.user.id).not.toBe(second.user.id);
      expect(first.user.id).not.toBe(takenId);
      expect(second.user.id).not.toBe(takenId);
    });

    it("changes no stored data and sends no event", async () => {
      const before = await storedState();

      await answerOf({ email: TAKEN_EMAIL });

      expect(await storedState()).toEqual(before);
      expect(before.users).toHaveLength(2);
      expect(before.factors).toHaveLength(1);
      expect(before.sessions).toHaveLength(1);
      expect(received).toEqual([]);
    });

    it("leaves the invitation pending and adds no member", async () => {
      const { id, linkValue } = await inviteTo(TAKEN_EMAIL);
      const before = await storedState();

      await answerOf({ email: TAKEN_EMAIL, invitationId: linkValue });

      expect(await storedState()).toEqual(before);
      expect(
        await prisma.invitation.findUniqueOrThrow({
          where: { id },
          select: { status: true },
        }),
      ).toEqual({ status: "pending" });
      expect(received).toEqual([]);
    });
  });

  describe("a sign-up with a new address", () => {
    it("stores the user from the answer and sends one sign-up event", async () => {
      const { user } = await answerOf({ email: NEW_EMAIL });

      expect(
        await prisma.user.findUniqueOrThrow({
          where: { email: NEW_EMAIL },
          select: { id: true, role: true, banned: true },
        }),
      ).toEqual({ id: user.id, role: "user", banned: false });
      expect(received.map(({ name }) => name)).toEqual(["auth.signed-up"]);
    });
  });
}
