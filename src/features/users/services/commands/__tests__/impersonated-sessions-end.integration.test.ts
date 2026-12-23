import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    auth: { twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import {
  applyBan,
  applyRemove,
  applyRole,
  applyTwoFactorReset,
  purgeSessions,
} from "../account-write";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";

const FROM_OTHERS = ["boss", "boss as celina", "celina"];
const EVERYTHING = [
  "boss",
  "boss as celina",
  "boss as staff",
  "celina",
  "staff",
  "staff as celina",
];

let staffId: string;
let bossId: string;

type OnApplied = Parameters<typeof purgeSessions>[1];

function ban(onApplied?: OnApplied) {
  return applyBan({
    userId: staffId,
    reason: "left the company",
    banExpires: null,
    now: NOW,
    actorIsSuperadmin: true,
    targetIsGlobalAdmin: true,
    onApplied,
  });
}

function changeRole(role: "user" | "admin", onApplied?: OnApplied) {
  return applyRole({
    userId: staffId,
    role,
    readRole: "admin",
    now: NOW,
    actorIsSuperadmin: true,
    losesAnAdmin: role === "user",
    onApplied,
  });
}

function remove(onApplied?: OnApplied) {
  return applyRemove({
    userId: staffId,
    actorUserId: bossId,
    readRole: "admin",
    now: NOW,
    actorIsSuperadmin: true,
    targetIsGlobalAdmin: true,
    onApplied,
  });
}

function resetFactor(onApplied?: OnApplied) {
  return applyTwoFactorReset({
    userId: staffId,
    actorIsSuperadmin: true,
    onApplied,
  });
}

async function createAdmin(
  email: string,
  factor: "on" | "none",
  role: "user" | "admin" | "superadmin",
): Promise<string> {
  const { id } = await createPasswordUser({
    email,
    password: PASSWORD,
    factor,
    role,
  });
  return id;
}

async function sessions(): Promise<string[]> {
  const rows = await prisma.session.findMany({ select: { token: true } });
  return rows.map(({ token }) => token).sort();
}

beforeEach(async () => {
  await resetDatabase();
  staffId = await createAdmin("staff@example.com", "on", "admin");
  bossId = await createAdmin("boss@example.com", "none", "superadmin");
  const celinaId = await createAdmin("celina@example.com", "none", "user");
  const expiresAt = new Date("2099-01-01T00:00:00.000Z");
  await prisma.session.createMany({
    data: [
      { token: "boss", userId: bossId, impersonatedBy: null },
      { token: "boss as celina", userId: celinaId, impersonatedBy: bossId },
      { token: "boss as staff", userId: staffId, impersonatedBy: bossId },
      { token: "celina", userId: celinaId, impersonatedBy: null },
      { token: "staff", userId: staffId, impersonatedBy: null },
      { token: "staff as celina", userId: celinaId, impersonatedBy: staffId },
    ].map((session) => ({ ...session, expiresAt })),
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sessions of an admin and sessions in which the admin acts as someone else", () => {
  it("both end with a ban", async () => {
    expect(await ban()).toBe("applied");

    expect(await sessions()).toEqual(FROM_OTHERS);
  });

  it("both end with a role change", async () => {
    expect(await changeRole("user")).toBe("applied");

    expect(await sessions()).toEqual(FROM_OTHERS);
  });

  it("both end with signing out everywhere", async () => {
    await purgeSessions(staffId);

    expect(await sessions()).toEqual(FROM_OTHERS);
  });

  it("both end with a two-factor reset", async () => {
    expect(await resetFactor()).toBe("applied");

    expect(await sessions()).toEqual(FROM_OTHERS);
  });

  it("both end with the removal of the account", async () => {
    expect(await remove()).toEqual({ outcome: "applied", organizationIds: [] });

    expect(await sessions()).toEqual(FROM_OTHERS);
  });

  it("stay when the account cannot be removed because its role changed meanwhile", async () => {
    await prisma.user.update({
      where: { id: staffId },
      data: { role: "user" },
    });

    expect(await remove()).toEqual({
      outcome: "lost-write",
      organizationIds: [],
    });

    expect(await sessions()).toEqual(EVERYTHING);
  });

  it("stay when the admin is already banned", async () => {
    await prisma.user.update({
      where: { id: staffId },
      data: { banned: true, banExpires: null },
    });

    expect(await ban()).toBe("lost-write");

    expect(await sessions()).toEqual(EVERYTHING);
  });

  it("stay when the role is the same as before", async () => {
    expect(await changeRole("admin")).toBe("applied");

    expect(await sessions()).toEqual(EVERYTHING);
  });

  it("stay when the role was changed meanwhile", async () => {
    await prisma.user.update({
      where: { id: staffId },
      data: { role: "user" },
    });

    expect(await changeRole("user")).toBe("lost-write");

    expect(await sessions()).toEqual(EVERYTHING);
  });

  it("stay when there is no factor to reset", async () => {
    await prisma.twoFactor.deleteMany({ where: { userId: staffId } });
    await prisma.user.update({
      where: { id: staffId },
      data: { twoFactorEnabled: false },
    });

    expect(await resetFactor()).toBe("not-enabled");

    expect(await sessions()).toEqual(EVERYTHING);
  });

  it.each([
    ["a ban", (fail: OnApplied) => ban(fail)],
    ["a role change", (fail: OnApplied) => changeRole("user", fail)],
    [
      "signing out everywhere",
      (fail: OnApplied) => purgeSessions(staffId, fail),
    ],
    ["the removal of the account", (fail: OnApplied) => remove(fail)],
    ["a two-factor reset", (fail: OnApplied) => resetFactor(fail)],
  ])("stay when %s fails in its last step", async (_change, run) => {
    await expect(
      run(async () => {
        throw new Error("event not stored");
      }),
    ).rejects.toThrow("event not stored");

    expect(await sessions()).toEqual(EVERYTHING);
  });
});
