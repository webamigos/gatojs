import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { received, mockLogger } = vi.hoisted(() => ({
  received: [] as unknown[],
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", async () => {
  const { userEvent } = await import("../define-events");
  const record = (event: unknown) => {
    received.push(event);
  };
  return {
    gatoConfig: {},
    get moduleEvents() {
      return [
        {
          module: "crm",
          value: {
            "crm.contact-linked": userEvent(z.object({ userId: z.string() })),
            "crm.deal-won": z.object({ dealId: z.string() }),
          },
        },
      ];
    },
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "account.profile-updated": { id: "probe.profile", run: record },
        },
      },
    ],
  };
});

import type { EventName } from "../define-events";
import { declaredEventScope, emitEvent, eventScope } from "../emit-event";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

beforeEach(() => {
  received.length = 0;
});

describe("eventScope", () => {
  it.each([
    ["account.profile-updated", "user"],
    ["account.password-changed", "user"],
    ["users.role-changed", "user"],
    ["users.banned", "user"],
    ["users.unbanned", "user"],
    ["users.removed", "user"],
    ["users.sessions-revoked", "user"],
    ["users.password-reset-sent", "user"],
    ["users.invited", "organization"],
    ["users.impersonation-started", "organization"],
    ["organizations.created", "organization"],
    ["organizations.timezone-changed", "organization"],
    ["auth.signed-up", "organization"],
    ["crm.contact-linked", "user"],
    ["crm.deal-won", "organization"],
  ])("%s has scope %s", (name, scope) => {
    expect(eventScope(name as EventName)).toBe(scope);
  });
});

describe("an event nobody declares", () => {
  it("has no declared scope", () => {
    expect(declaredEventScope("crm.unknown")).toBeUndefined();
  });

  it("is treated as an organization event", () => {
    expect(eventScope("crm.unknown" as EventName)).toBe("organization");
  });
});

describe("emitEvent with a user event", () => {
  it("delivers account.profile-updated through the registry with a null organization", async () => {
    await emitEvent(
      { organizationId: null, actorUserId: "u-1", impersonatedBy: "a-1" },
      "account.profile-updated",
      { userId: "u-1", fields: ["name"] },
    );

    expect(received).toStrictEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "account.profile-updated",
        scope: "user",
        organizationId: null,
        actorUserId: "u-1",
        serviceMode: false,
        impersonatedBy: "a-1",
        payload: { userId: "u-1", fields: ["name"] },
      },
    ]);
  });
});
