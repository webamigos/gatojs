import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { hasJoinedByInvitation } from "../get-joined-invitation-query";

const EMAIL = "invitee@example.com";
const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";

let world: {
  ownerId: string;
  inviteeId: string;
  otherId: string;
  orgA: string;
  orgB: string;
};

async function invited(input: {
  organizationId: string;
  email?: string;
  status?: "pending" | "accepted" | "canceled";
  expiresAt?: Date;
}): Promise<string> {
  const email = input.email ?? EMAIL;
  const { id } = await createInvitation({
    organizationId: input.organizationId,
    inviterId: world.ownerId,
    email,
    status: input.status ?? "accepted",
    expiresAt: input.expiresAt ?? new Date("2099-01-01T00:00:00.000Z"),
  });
  return createInvitationLinkValue({ id, email });
}

async function join(userId: string, organizationId: string): Promise<void> {
  await prisma.member.create({
    data: { userId, organizationId, role: "member" },
  });
}

function askAsInvitee(linkValue: string, email = EMAIL): Promise<boolean> {
  return hasJoinedByInvitation({ linkValue, userId: world.inviteeId, email });
}

beforeEach(async () => {
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.com" });
  const invitee = await createUser({ email: EMAIL });
  const other = await createUser({ email: "other@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  world = {
    ownerId: owner.id,
    inviteeId: invitee.id,
    otherId: other.id,
    orgA: orgA.id,
    orgB: orgB.id,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("hasJoinedByInvitation", () => {
  it("is true for a member whose invitation was accepted", async () => {
    const linkValue = await invited({ organizationId: world.orgA });
    await join(world.inviteeId, world.orgA);

    expect(await askAsInvitee(linkValue)).toBe(true);
  });

  it("is true for the bare id of an older link", async () => {
    const linkValue = await invited({ organizationId: world.orgA });
    await join(world.inviteeId, world.orgA);

    expect(await askAsInvitee(linkValue.slice(0, 36))).toBe(true);
  });

  it("is true after the date on which the accepted invitation would expire", async () => {
    const linkValue = await invited({
      organizationId: world.orgA,
      expiresAt: new Date("2026-01-02T00:00:00.000Z"),
    });
    await join(world.inviteeId, world.orgA);

    expect(await askAsInvitee(linkValue)).toBe(true);
  });

  it.each([
    ["invitee@example.com", "Invitee@Example.com"],
    ["Invitee@Example.com", "invitee@example.com"],
  ])(
    "ignores letter case: invitation for %s, session of %s",
    async (invitedEmail, sessionEmail) => {
      const linkValue = await invited({
        organizationId: world.orgA,
        email: invitedEmail,
      });
      await join(world.inviteeId, world.orgA);

      expect(await askAsInvitee(linkValue, sessionEmail)).toBe(true);
    },
  );

  it.each(["pending", "canceled"] as const)(
    "is false for a %s invitation, also for a member",
    async (status) => {
      const linkValue = await invited({ organizationId: world.orgA, status });
      await join(world.inviteeId, world.orgA);

      expect(await askAsInvitee(linkValue)).toBe(false);
    },
  );

  it("is false for an accepted invitation of another email, also for a member of its organization", async () => {
    const linkValue = await invited({
      organizationId: world.orgA,
      email: "other@example.com",
    });
    await join(world.otherId, world.orgA);
    await join(world.inviteeId, world.orgA);

    expect(await askAsInvitee(linkValue)).toBe(false);
  });

  it.each(["invite_@example.com", "%"])(
    "does not read the session email %s as a pattern",
    async (sessionEmail) => {
      const linkValue = await invited({ organizationId: world.orgA });
      await join(world.inviteeId, world.orgA);

      expect(await askAsInvitee(linkValue, sessionEmail)).toBe(false);
    },
  );

  it("is false for a person who is no longer a member, while others are", async () => {
    const linkValue = await invited({ organizationId: world.orgA });
    await join(world.otherId, world.orgA);

    expect(await askAsInvitee(linkValue)).toBe(false);
  });

  it("is false for a member of another organization only", async () => {
    const linkValue = await invited({ organizationId: world.orgA });
    await join(world.inviteeId, world.orgB);

    expect(await askAsInvitee(linkValue)).toBe(false);
  });

  it("answers for the invitation of the link, not for another one of the same person", async () => {
    const joined = await invited({ organizationId: world.orgA });
    await join(world.inviteeId, world.orgA);
    const waiting = await invited({
      organizationId: world.orgB,
      status: "pending",
    });

    expect(await askAsInvitee(waiting)).toBe(false);
    expect(await askAsInvitee(joined)).toBe(true);
  });

  it("is false for an invitation that does not exist", async () => {
    await invited({ organizationId: world.orgA });
    await join(world.inviteeId, world.orgA);

    expect(await askAsInvitee(UNKNOWN_ID)).toBe(false);
  });
});
