import type { GenericEndpointContext } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { transaction, tx } = vi.hoisted(() => ({
  transaction: vi.fn(),
  tx: {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    session: { count: vi.fn(), deleteMany: vi.fn() },
    user: { findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
    twoFactor: { deleteMany: vi.fn(), create: vi.fn() },
  },
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { $transaction: transaction },
}));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { logger } from "@/shared/lib/logger";
import {
  removeFactorBeforeDisable,
  restoreFactorOnFailure,
} from "../two-factor-undo";
import {
  FORGOTTEN_SESSION_COOKIES,
  insideEndpoint,
  openSession,
  SESSION_EXPIRED,
} from "./auth-endpoint-context";

const DISABLE = "/two-factor/disable";
const SESSION_ID = "0d5b7c0e-3a6f-4f0c-9b51-6f3e1c2d4a01";
const USER_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const OWN_SESSION = openSession({ id: SESSION_ID, userId: USER_ID });
const FACTOR = {
  id: "5a1c9e77-2b64-4d1e-8c3f-0a9b8c7d6e01",
  userId: USER_ID,
  secret: "encrypted-secret",
  backupCodes: "encrypted-codes",
  verified: true,
};
const ENDPOINT_ERROR = new Error("endpoint failed");

async function endpointFails(): Promise<never> {
  throw ENDPOINT_ERROR;
}

function storedFactor(factor: typeof FACTOR | null): void {
  tx.user.findUniqueOrThrow.mockResolvedValue({
    twoFactorEnabled: factor !== null,
    twoFactor: factor,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  transaction.mockReset();
  transaction.mockImplementation(async (work: (client: unknown) => unknown) =>
    work(tx),
  );
  tx.session.count.mockReset().mockResolvedValue(1);
  tx.session.deleteMany.mockReset().mockResolvedValue({ count: 0 });
  tx.user.updateMany.mockReset().mockResolvedValue({ count: 1 });
  tx.twoFactor.deleteMany.mockReset().mockResolvedValue({ count: 1 });
  tx.twoFactor.create.mockReset().mockResolvedValue(FACTOR);
  tx.user.findUniqueOrThrow.mockReset();
  storedFactor(FACTOR);
});

describe("a user row written by anything but turning the factor off", () => {
  it.each([null, undefined])(
    "outside a request (context %s): the factor is not touched",
    async (context) => {
      await expect(
        removeFactorBeforeDisable({ settingOn: true, context }),
      ).resolves.toBeUndefined();

      expect(transaction).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["with the setting off", false, DISABLE],
    ["on another path", true, "/update-user"],
    ["on the path that turns it on", true, "/two-factor/enable"],
  ])("%s: the factor is not touched", async (_case, settingOn, path) => {
    const { error } = await insideEndpoint(
      { path, session: OWN_SESSION },
      (context) => removeFactorBeforeDisable({ settingOn, context }),
    );

    expect(error).toBeUndefined();
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe("turning the factor off without a live session", () => {
  it("a request without a session answers 401 and touches nothing", async () => {
    const { error, setCookies } = await insideEndpoint(
      { path: DISABLE, session: null },
      (context) => removeFactorBeforeDisable({ settingOn: true, context }),
    );

    expect(error).toMatchObject(SESSION_EXPIRED);
    expect(setCookies).toEqual(FORGOTTEN_SESSION_COOKIES);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("a session ended meanwhile answers 401 and removes nothing", async () => {
    tx.session.count.mockResolvedValue(0);

    const { error, setCookies } = await insideEndpoint(
      { path: DISABLE, session: OWN_SESSION },
      (context) => removeFactorBeforeDisable({ settingOn: true, context }),
    );

    expect(error).toMatchObject(SESSION_EXPIRED);
    expect(setCookies).toEqual(FORGOTTEN_SESSION_COOKIES);
    expect(tx.user.updateMany).not.toHaveBeenCalled();
    expect(tx.twoFactor.deleteMany).not.toHaveBeenCalled();
  });
});

describe("a request to turn the factor off that fails", () => {
  function silencedErrors() {
    return vi.spyOn(logger, "error").mockImplementation(() => undefined);
  }

  async function removeThenFail(context: GenericEndpointContext) {
    await removeFactorBeforeDisable({ settingOn: true, context });
    return restoreFactorOnFailure(USER_ID, context.context, endpointFails);
  }

  it("puts back the removed row as it was and passes the error on", async () => {
    const logged = silencedErrors();

    const { error } = await insideEndpoint(
      { path: DISABLE, session: OWN_SESSION },
      removeThenFail,
    );

    expect(error).toBe(ENDPOINT_ERROR);
    expect(tx.twoFactor.create.mock.calls).toEqual([[{ data: FACTOR }]]);
    expect(logged).not.toHaveBeenCalled();
  });

  it("after nothing was removed puts nothing back and logs nothing", async () => {
    const logged = silencedErrors();

    const { error } = await insideEndpoint(
      { path: DISABLE, session: OWN_SESSION },
      (context) =>
        restoreFactorOnFailure(USER_ID, context.context, endpointFails),
    );

    expect(error).toBe(ENDPOINT_ERROR);
    expect(transaction).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it("of a user without a factor puts nothing back and logs nothing", async () => {
    storedFactor(null);
    const logged = silencedErrors();

    const { error } = await insideEndpoint(
      { path: DISABLE, session: OWN_SESSION },
      removeThenFail,
    );

    expect(error).toBe(ENDPOINT_ERROR);
    expect(tx.twoFactor.create).not.toHaveBeenCalled();
    expect(tx.session.deleteMany).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it("never puts back what another request removed", async () => {
    const { error } = await insideEndpoint(
      { path: DISABLE, session: OWN_SESSION },
      async (context) => {
        await insideEndpoint({ path: DISABLE, session: OWN_SESSION }, (other) =>
          removeFactorBeforeDisable({ settingOn: true, context: other }),
        );
        return restoreFactorOnFailure(USER_ID, context.context, endpointFails);
      },
    );

    expect(error).toBe(ENDPOINT_ERROR);
    expect(tx.twoFactor.create).not.toHaveBeenCalled();
  });

  it("logs a restore that fails with the user and without the secret, and passes the first error on", async () => {
    const logged = silencedErrors();
    const restoreError = new Error("factor row refused");
    tx.twoFactor.create.mockRejectedValue(restoreError);

    const { error } = await insideEndpoint(
      { path: DISABLE, session: OWN_SESSION },
      removeThenFail,
    );

    expect(error).toBe(ENDPOINT_ERROR);
    expect(logged.mock.calls).toEqual([
      [
        expect.stringMatching(/^\[AUTH\] \S/),
        { userId: USER_ID, error: restoreError },
      ],
    ]);
  });
});

describe("a request to turn the factor off that succeeds", () => {
  it("answers the result and does not put the factor back", async () => {
    const answer = { status: true };

    const { result } = await insideEndpoint(
      { path: DISABLE, session: OWN_SESSION },
      async (context) => {
        await removeFactorBeforeDisable({ settingOn: true, context });
        return restoreFactorOnFailure(
          USER_ID,
          context.context,
          async () => answer,
        );
      },
    );

    expect(result).toBe(answer);
    expect(tx.twoFactor.deleteMany).toHaveBeenCalledTimes(1);
    expect(tx.twoFactor.create).not.toHaveBeenCalled();
  });
});
