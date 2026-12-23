import { APIError } from "better-auth/api";
import type { GenericEndpointContext } from "better-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { emitEvent } = vi.hoisted(() => ({ emitEvent: vi.fn() }));

vi.mock("@/shared/lib/events/emit-event", () => ({ emitEvent }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { verification: { deleteMany: async () => ({ count: 0 }) } },
}));

import { eventsPlugin } from "../events-plugin";
import { cleanUpAfterPasswordStored } from "../password-change-cleanup";
import { insideEndpoint, openSession } from "./auth-endpoint-context";

const CHANGE = "/change-password";
const USER_ID = "7b0e2a52-0f3c-4b8a-9a58-1f2f4d6f7a01";
const OWN_SESSION = openSession({
  id: "0d5b7c0e-3a6f-4f0c-9b51-6f3e1c2d4a01",
  userId: USER_ID,
});

const REFUSED = new APIError("UNAUTHORIZED", { code: "SESSION_EXPIRED" });

async function reportChange(input: {
  stored: boolean;
  session: typeof OWN_SESSION | null;
  returned?: unknown;
}) {
  return insideEndpoint(
    { path: CHANGE, session: OWN_SESSION },
    async (context: GenericEndpointContext) => {
      if (input.stored) {
        await cleanUpAfterPasswordStored({
          settingOn: true,
          context,
          userId: USER_ID,
        });
      }
      Object.assign(context.context, {
        session: input.session,
        returned: input.returned ?? REFUSED,
      });
      for (const { matcher, handler } of eventsPlugin.hooks.after) {
        if (matcher(context as never)) {
          await handler({
            ...context,
            body: { revokeOtherSessions: true },
          } as never);
        }
      }
    },
  );
}

beforeEach(() => {
  emitEvent.mockReset().mockResolvedValue(undefined);
});

describe("a password change refused after the new password was stored", () => {
  it("is reported for the user of the session, without claiming that other sessions ended", async () => {
    const { error } = await reportChange({
      stored: true,
      session: OWN_SESSION,
    });

    expect(error).toBeUndefined();
    expect(emitEvent.mock.calls).toEqual([
      [
        expect.objectContaining({
          organizationId: null,
          actorUserId: USER_ID,
          impersonatedBy: null,
        }),
        "account.password-changed",
        { userId: USER_ID, method: "change", otherSessionsRevoked: false },
      ],
    ]);
  });

  it("whose session is gone is not reported and does not throw", async () => {
    const { error } = await reportChange({
      stored: true,
      session: null,
    });

    expect(error).toBeUndefined();
    expect(emitEvent).not.toHaveBeenCalled();
  });
});

describe("a password change refused before the new password was stored", () => {
  it("is not reported", async () => {
    const { error } = await reportChange({
      stored: false,
      session: OWN_SESSION,
    });

    expect(error).toBeUndefined();
    expect(emitEvent).not.toHaveBeenCalled();
  });
});

describe("a password change that succeeds", () => {
  it("is reported with the other sessions that it ended", async () => {
    await reportChange({
      stored: true,
      session: OWN_SESSION,
      returned: { user: { id: USER_ID } },
    });

    expect(emitEvent.mock.calls).toEqual([
      [
        expect.objectContaining({ actorUserId: USER_ID }),
        "account.password-changed",
        { userId: USER_ID, method: "change", otherSessionsRevoked: true },
      ],
    ]);
  });
});
