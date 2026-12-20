// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { coreEvents } from "../core-events";
import type { DomainEvent } from "../define-events";
import { createEventBus } from "../event-bus";

const ORIGIN = { organizationId: "org-a", actorUserId: "u1" };

async function deliveredPayloads(
  name: string,
  payload: Record<string, unknown>,
): Promise<unknown[]> {
  const received: DomainEvent[] = [];
  const bus = createEventBus({
    core: coreEvents,
    events: [],
    subscribers: [
      {
        module: "probe",
        value: {
          [name]: {
            id: "probe.listener",
            run: (event: DomainEvent) => {
              received.push(event);
            },
          },
        },
      },
    ] as unknown as Parameters<typeof createEventBus>[0]["subscribers"],
  });
  await bus.emit(ORIGIN, name, payload);
  return received.map((event) => event.payload);
}

describe("core events without organization roles in the config", () => {
  it.each(["owner", "admin", "member"])(
    "delivers organizations.member-added with the role %s",
    async (role) => {
      expect(
        await deliveredPayloads("organizations.member-added", {
          memberId: "m1",
          userId: "u2",
          role,
        }),
      ).toEqual([{ memberId: "m1", userId: "u2", role }]);
    },
  );

  it.each(["owner", "admin", "member"])(
    "delivers organizations.member-removed with the role %s",
    async (role) => {
      expect(
        await deliveredPayloads("organizations.member-removed", {
          memberId: "m1",
          userId: "u2",
          role,
        }),
      ).toEqual([{ memberId: "m1", userId: "u2", role }]);
    },
  );

  it.each(["owner", "admin", "member"])(
    "delivers users.invited with the role %s",
    async (role) => {
      expect(
        await deliveredPayloads("users.invited", {
          invitationId: "i1",
          email: "a@example.com",
          role,
        }),
      ).toEqual([{ invitationId: "i1", email: "a@example.com", role }]);
    },
  );

  it("delivers a role change from member to admin", async () => {
    expect(
      await deliveredPayloads("organizations.member-role-changed", {
        memberId: "m1",
        userId: "u2",
        previousRole: "member",
        role: "admin",
      }),
    ).toEqual([
      { memberId: "m1", userId: "u2", previousRole: "member", role: "admin" },
    ]);
  });

  it.each([
    "organizations.member-added",
    "organizations.member-removed",
    "users.invited",
  ] as const)(
    "%s rejects accountant, a role only a config declares",
    (name) => {
      const payload =
        name === "users.invited"
          ? { invitationId: "i1", email: "a@example.com", role: "accountant" }
          : { memberId: "m1", userId: "u2", role: "accountant" };
      expect(coreEvents[name].safeParse(payload).success).toBe(false);
    },
  );

  it("organizations.member-role-changed rejects a change to accountant, a role only a config declares", () => {
    expect(
      coreEvents["organizations.member-role-changed"].safeParse({
        memberId: "m1",
        userId: "u2",
        previousRole: "member",
        role: "accountant",
      }).success,
    ).toBe(false);
  });
});
