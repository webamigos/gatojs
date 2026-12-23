import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    auth: { twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { createSession, resetDatabase } from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import {
  removeFactorOfLiveSession,
  restoreRemovedFactor,
  turnOffUnconfirmedFactor,
} from "../account-write";

const PASSWORD = "Password-123";
const ENDED_SESSION_ID = "0d5b7c0e-3a6f-4f0c-9b51-6f3e1c2d4a01";

let annaId: string;
let celinaId: string;
let annaSessionId: string;

async function createWithSession(
  email: string,
  factor: "on" | "none",
): Promise<{ id: string; sessionId: string }> {
  const { id } = await createPasswordUser({
    email,
    password: PASSWORD,
    factor,
  });
  const session = await createSession({
    userId: id,
    activeOrganizationId: null,
  });
  return { id, sessionId: session.id };
}

function stateOf(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactor: true,
      sessions: { select: { id: true } },
    },
  });
}

async function setFlag(
  userId: string,
  twoFactorEnabled: boolean | null,
): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { twoFactorEnabled },
  });
}

async function removedFromAnna() {
  const removed = await removeFactorOfLiveSession({
    userId: annaId,
    sessionId: annaSessionId,
  });
  if (removed === "session-ended" || removed.factor === null) {
    throw new Error("fixture: the factor was not removed");
  }
  return { enabled: removed.enabled, factor: removed.factor };
}

beforeEach(async () => {
  await resetDatabase();
  const anna = await createWithSession("anna@example.com", "on");
  annaId = anna.id;
  annaSessionId = anna.sessionId;
  celinaId = (await createWithSession("celina@example.com", "on")).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("removing the factor for a session", () => {
  it("that has ended removes nothing, although other sessions are open", async () => {
    const before = await stateOf(annaId);

    expect(
      await removeFactorOfLiveSession({
        userId: annaId,
        sessionId: ENDED_SESSION_ID,
      }),
    ).toBe("session-ended");

    expect(await stateOf(annaId)).toEqual(before);
    expect(before).toMatchObject({
      twoFactorEnabled: true,
      twoFactor: { verified: true },
    });
  });

  it("that is open turns the flag off, removes the row and answers what was removed", async () => {
    const { twoFactor } = await stateOf(annaId);
    const celinaBefore = await stateOf(celinaId);

    expect(
      await removeFactorOfLiveSession({
        userId: annaId,
        sessionId: annaSessionId,
      }),
    ).toEqual({ enabled: true, factor: twoFactor });

    expect(twoFactor).toMatchObject({ userId: annaId, verified: true });
    expect(await stateOf(annaId)).toEqual({
      twoFactorEnabled: false,
      twoFactor: null,
      sessions: [{ id: annaSessionId }],
    });
    expect(await stateOf(celinaId)).toEqual(celinaBefore);
  });

  it("of a user without a factor answers that there was none", async () => {
    const darek = await createWithSession("darek@example.com", "none");

    expect(
      await removeFactorOfLiveSession({
        userId: darek.id,
        sessionId: darek.sessionId,
      }),
    ).toEqual({ enabled: false, factor: null });
  });
});

describe("putting a removed factor back", () => {
  it("restores the row and the flag and ends only this user's sessions", async () => {
    const { twoFactor } = await stateOf(annaId);
    const celinaBefore = await stateOf(celinaId);
    const removed = await removedFromAnna();

    await restoreRemovedFactor(removed);

    expect(await stateOf(annaId)).toEqual({
      twoFactorEnabled: true,
      twoFactor,
      sessions: [],
    });
    expect(await stateOf(celinaId)).toEqual(celinaBefore);
  });

  it("leaves a factor that was set up meanwhile, with its flag and the sessions", async () => {
    const removed = await removedFromAnna();
    await prisma.twoFactor.create({
      data: {
        userId: annaId,
        secret: "newer-secret",
        backupCodes: "newer-codes",
        verified: false,
      },
    });

    await restoreRemovedFactor(removed);

    expect(await stateOf(annaId)).toMatchObject({
      twoFactorEnabled: false,
      twoFactor: { secret: "newer-secret", verified: false },
      sessions: [{ id: annaSessionId }],
    });
  });

  it("does nothing for a user who was removed meanwhile", async () => {
    const removed = await removedFromAnna();
    await prisma.user.delete({ where: { id: annaId } });

    await expect(restoreRemovedFactor(removed)).resolves.toBeUndefined();

    expect(await prisma.twoFactor.count({ where: { userId: annaId } })).toBe(0);
  });
});

describe("turning off a flag without a confirmed factor", () => {
  it("does not touch another user in the same state", async () => {
    await prisma.twoFactor.deleteMany();

    await turnOffUnconfirmedFactor(annaId);

    expect(await stateOf(annaId)).toMatchObject({ twoFactorEnabled: false });
    expect(await stateOf(celinaId)).toMatchObject({ twoFactorEnabled: true });
  });

  it("leaves a confirmed factor on", async () => {
    const before = await stateOf(annaId);

    await turnOffUnconfirmedFactor(annaId);

    expect(await stateOf(annaId)).toEqual(before);
  });

  it("leaves a flag that was never set", async () => {
    await setFlag(annaId, null);
    await prisma.twoFactor.deleteMany();

    await turnOffUnconfirmedFactor(annaId);

    expect(await stateOf(annaId)).toMatchObject({ twoFactorEnabled: null });
  });
});
