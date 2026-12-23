import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    auth: { twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));

import {
  backendPid,
  firstPidBlockedBy,
  type Tx,
} from "@/features/users/__tests__/lock-interleave-fixture";
import { prisma } from "@/shared/lib/prisma";
import { createSession, resetDatabase } from "@/test/integration/database";
import {
  storeVerifications,
  twoFactorStateOf,
  verificationIdentifiers,
} from "@/test/integration/two-factor-rows";
import {
  createPasswordUser,
  type FactorState,
} from "@/test/integration/two-factor-user";
import { applyTwoFactorReset } from "../account-write";

const PASSWORD = "Password-123";
const ON = { twoFactorEnabled: true, factorRows: 1, sessions: 2 };
const RESET = { twoFactorEnabled: false, factorRows: 0, sessions: 0 };

let annaId: string;
let celinaId: string;

async function createWithTwoSessions(input: {
  email: string;
  factor: FactorState;
  role?: "user" | "admin" | "superadmin";
}): Promise<string> {
  const { id } = await createPasswordUser({ ...input, password: PASSWORD });
  await createSession({ userId: id, activeOrganizationId: null });
  await createSession({ userId: id, activeOrganizationId: null });
  return id;
}

beforeEach(async () => {
  await resetDatabase();
  annaId = await createWithTwoSessions({
    email: "anna@example.com",
    factor: "on",
  });
  celinaId = await createWithTwoSessions({
    email: "celina@example.com",
    factor: "on",
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("applyTwoFactorReset: what it removes", () => {
  it("turns the flag off and removes the factor, both kinds of verification rows and every session", async () => {
    await storeVerifications([
      { identifier: "2fa-anna", value: annaId },
      { identifier: "trust-device-anna", value: annaId },
    ]);

    const outcome = await applyTwoFactorReset({
      userId: annaId,
      actorIsSuperadmin: false,
    });

    expect(outcome).toBe("applied");
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
    expect(await verificationIdentifiers()).toEqual([]);
  });

  it("leaves the factor, the sessions and the verification rows of another user", async () => {
    await storeVerifications([
      { identifier: "2fa-anna", value: annaId },
      { identifier: "2fa-celina", value: celinaId },
      { identifier: "trust-device-anna", value: annaId },
      { identifier: "trust-device-celina", value: celinaId },
    ]);

    await applyTwoFactorReset({ userId: annaId, actorIsSuperadmin: false });

    expect(await twoFactorStateOf(celinaId)).toEqual(ON);
    expect(await verificationIdentifiers()).toEqual([
      "2fa-celina",
      "trust-device-celina",
    ]);
  });

  it("leaves rows whose value only contains, starts with or is a part of the user id", async () => {
    await storeVerifications([
      { identifier: "2fa-anna", value: annaId },
      { identifier: "2fa-id-is-a-prefix", value: `${annaId}-1` },
      { identifier: "2fa-id-is-inside", value: `{"userId":"${annaId}"}` },
      { identifier: "2fa-part-of-the-id", value: annaId.slice(0, 8) },
      { identifier: "trust-device-id-is-a-prefix", value: `${annaId}0` },
      { identifier: "trust-device-id-is-a-suffix", value: `user-${annaId}` },
    ]);

    await applyTwoFactorReset({ userId: annaId, actorIsSuperadmin: false });

    expect(await verificationIdentifiers()).toEqual([
      "2fa-id-is-a-prefix",
      "2fa-id-is-inside",
      "2fa-part-of-the-id",
      "trust-device-id-is-a-prefix",
      "trust-device-id-is-a-suffix",
    ]);
  });

  it("leaves the user's verification rows that do not start with 2fa- or trust-device-", async () => {
    await storeVerifications([
      { identifier: "2fa-anna", value: annaId },
      { identifier: "2fast", value: annaId },
      { identifier: "email-verification-anna", value: annaId },
      { identifier: "old-2fa-anna", value: annaId },
      { identifier: "old-trust-device-anna", value: annaId },
      { identifier: "reset-password:anna", value: annaId },
      { identifier: "trust-device-anna", value: annaId },
      { identifier: "trust-devices", value: annaId },
    ]);

    await applyTwoFactorReset({ userId: annaId, actorIsSuperadmin: false });

    expect(await verificationIdentifiers()).toEqual([
      "2fast",
      "email-verification-anna",
      "old-2fa-anna",
      "old-trust-device-anna",
      "reset-password:anna",
      "trust-devices",
    ]);
  });
});

describe("applyTwoFactorReset: whom it applies to", () => {
  it("does not touch a superadmin when the actor is not one", async () => {
    const serviceId = await createWithTwoSessions({
      email: "service@example.com",
      factor: "on",
      role: "superadmin",
    });
    await storeVerifications([
      { identifier: "2fa-service", value: serviceId },
      { identifier: "trust-device-service", value: serviceId },
    ]);
    const onApplied = vi.fn(async () => undefined);

    const outcome = await applyTwoFactorReset({
      userId: serviceId,
      actorIsSuperadmin: false,
      onApplied,
    });

    expect(outcome).toBe("not-enabled");
    expect(await twoFactorStateOf(serviceId)).toEqual(ON);
    expect(await verificationIdentifiers()).toEqual([
      "2fa-service",
      "trust-device-service",
    ]);
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("resets a superadmin when the actor is one", async () => {
    const serviceId = await createWithTwoSessions({
      email: "service@example.com",
      factor: "on",
      role: "superadmin",
    });

    const outcome = await applyTwoFactorReset({
      userId: serviceId,
      actorIsSuperadmin: true,
    });

    expect(outcome).toBe("applied");
    expect(await twoFactorStateOf(serviceId)).toEqual(RESET);
  });

  it("removes an enrolment that was never confirmed", async () => {
    const dorotaId = await createWithTwoSessions({
      email: "dorota@example.com",
      factor: "unconfirmed",
    });

    const outcome = await applyTwoFactorReset({
      userId: dorotaId,
      actorIsSuperadmin: false,
    });

    expect(outcome).toBe("applied");
    expect(await twoFactorStateOf(dorotaId)).toEqual(RESET);
  });

  it("clears a flag that has no factor behind it", async () => {
    await prisma.twoFactor.delete({ where: { userId: annaId } });

    const outcome = await applyTwoFactorReset({
      userId: annaId,
      actorIsSuperadmin: false,
    });

    expect(outcome).toBe("applied");
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
  });

  it.each([false, null])(
    "a user without the factor, with the flag stored as %s, keeps the sessions and the verification rows",
    async (flag) => {
      const basiaId = await createWithTwoSessions({
        email: "basia@example.com",
        factor: "none",
      });
      await prisma.user.update({
        where: { id: basiaId },
        data: { twoFactorEnabled: flag },
      });
      await storeVerifications([
        { identifier: "trust-device-basia", value: basiaId },
      ]);
      const onApplied = vi.fn(async () => undefined);

      const outcome = await applyTwoFactorReset({
        userId: basiaId,
        actorIsSuperadmin: true,
        onApplied,
      });

      expect(outcome).toBe("not-enabled");
      expect(await twoFactorStateOf(basiaId)).toEqual({
        twoFactorEnabled: flag,
        factorRows: 0,
        sessions: 2,
      });
      expect(await verificationIdentifiers()).toEqual(["trust-device-basia"]);
      expect(onApplied).not.toHaveBeenCalled();
    },
  );

  it("a second reset of the same user is not applied", async () => {
    await applyTwoFactorReset({ userId: annaId, actorIsSuperadmin: false });

    expect(
      await applyTwoFactorReset({ userId: annaId, actorIsSuperadmin: false }),
    ).toBe("not-enabled");
  });

  it("an unknown user is not applied and changes nobody", async () => {
    expect(
      await applyTwoFactorReset({
        userId: "11111111-1111-4111-8111-111111111111",
        actorIsSuperadmin: true,
      }),
    ).toBe("not-enabled");
    expect(await twoFactorStateOf(annaId)).toEqual(ON);
    expect(await twoFactorStateOf(celinaId)).toEqual(ON);
  });
});

describe("applyTwoFactorReset: one transaction", () => {
  it("calls onApplied once, inside the transaction, after every write", async () => {
    await storeVerifications([{ identifier: "2fa-anna", value: annaId }]);
    const seen: unknown[] = [];

    await applyTwoFactorReset({
      userId: annaId,
      actorIsSuperadmin: false,
      onApplied: async (tx) => {
        seen.push({
          inside: {
            user: await tx.user.findUniqueOrThrow({
              where: { id: annaId },
              select: { twoFactorEnabled: true },
            }),
            factorRows: await tx.twoFactor.count({ where: { userId: annaId } }),
            verifications: await tx.verification.count(),
            sessions: await tx.session.count({ where: { userId: annaId } }),
          },
          outside: await twoFactorStateOf(annaId),
        });
      },
    });

    expect(seen).toEqual([
      {
        inside: {
          user: { twoFactorEnabled: false },
          factorRows: 0,
          verifications: 0,
          sessions: 0,
        },
        outside: ON,
      },
    ]);
  });

  it("a failing onApplied rolls everything back", async () => {
    await storeVerifications([
      { identifier: "2fa-anna", value: annaId },
      { identifier: "trust-device-anna", value: annaId },
    ]);

    await expect(
      applyTwoFactorReset({
        userId: annaId,
        actorIsSuperadmin: false,
        onApplied: async () => {
          throw new Error("event failed");
        },
      }),
    ).rejects.toThrow("event failed");

    expect(await twoFactorStateOf(annaId)).toEqual(ON);
    expect(await verificationIdentifiers()).toEqual([
      "2fa-anna",
      "trust-device-anna",
    ]);
  });
});

describe("applyTwoFactorReset: two resets at the same moment", () => {
  it("only the first is applied when the second starts before the first commits", async () => {
    const started: Promise<string>[] = [];
    let applied = 0;
    const resetAnna = (onApplied: (tx: Tx) => Promise<void>) =>
      applyTwoFactorReset({
        userId: annaId,
        actorIsSuperadmin: false,
        onApplied: async (tx) => {
          applied += 1;
          await onApplied(tx);
        },
      });

    const first = await resetAnna(async (tx) => {
      started.push(resetAnna(async () => undefined));
      await firstPidBlockedBy(await backendPid(tx));
    });
    const [second] = await Promise.all(started);

    expect(first).toBe("applied");
    expect(second).toBe("not-enabled");
    expect(applied).toBe(1);
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
  });
});
