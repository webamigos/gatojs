import { beforeEach, describe, expect, it, vi } from "vitest";

const { received, disabledRan, mockLogger } = vi.hoisted(() => ({
  received: [] as unknown[],
  disabledRan: [] as unknown[],
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/server-registry.generated", async () => {
  const { enabledModuleEntries } =
    await import("@/shared/lib/modules/gato-config");
  return {
    gatoConfig: {},
    moduleEvents: [],
    moduleSubscribers: enabledModuleEntries(
      [
        {
          module: "invoices",
          value: {
            "users.invited": {
              id: "invoices.on-invited",
              run: (event: unknown) => {
                disabledRan.push(event);
              },
            },
          },
        },
        {
          module: "probe",
          value: {
            "users.invited": {
              id: "probe.record",
              run: (event: unknown) => {
                received.push(event);
              },
            },
          },
        },
      ],
      { modules: { invoices: { enabled: false } } },
    ),
  };
});

import { emitEvent, eventOrigin } from "@/shared/lib/events";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const ORIGIN = { organizationId: "org-a", actorUserId: "u1" };

beforeEach(() => {
  received.length = 0;
  disabledRan.length = 0;
});

describe("eventOrigin", () => {
  it("maps the context organization, user and serviceMode false to the origin", () => {
    expect(
      eventOrigin({
        organizationId: "org-a",
        userId: "u1",
        orgRole: "member",
        memberRole: "member",
        userRole: "user",
        serviceMode: false,
        timezone: "UTC",
        impersonatedBy: null,
      }),
    ).toStrictEqual({
      organizationId: "org-a",
      actorUserId: "u1",
      serviceMode: false,
      impersonatedBy: null,
    });
  });

  it("an impersonation context maps the target as actor and the real person as impersonatedBy", () => {
    expect(
      eventOrigin({
        organizationId: "org-a",
        userId: "u-target",
        orgRole: "member",
        memberRole: "member",
        userRole: "user",
        serviceMode: false,
        timezone: "UTC",
        impersonatedBy: "u-admin",
      }),
    ).toStrictEqual({
      organizationId: "org-a",
      actorUserId: "u-target",
      serviceMode: false,
      impersonatedBy: "u-admin",
    });
  });

  it("in service mode the superadmin is the actor of the entered organization and serviceMode is true", () => {
    expect(
      eventOrigin({
        organizationId: "org-b",
        userId: "super-1",
        orgRole: "owner",
        memberRole: "owner",
        userRole: "superadmin",
        serviceMode: true,
        timezone: "UTC",
        impersonatedBy: null,
      }),
    ).toStrictEqual({
      organizationId: "org-b",
      actorUserId: "super-1",
      serviceMode: true,
      impersonatedBy: null,
    });
  });
});

describe("emitEvent", () => {
  it("delivers users.invited from the registry to a subscriber with the origin and the payload", async () => {
    await emitEvent(ORIGIN, "users.invited", {
      invitationId: "i1",
      email: "a@b.c",
      role: "member",
    });

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: "i1", email: "a@b.c", role: "member" },
      },
    ]);
  });

  it("a disabled module's subscribers do not run", async () => {
    await emitEvent(ORIGIN, "users.invited", {
      invitationId: "i1",
      email: "a@b.c",
      role: "member",
    });

    expect(disabledRan).toEqual([]);
    expect(received).toHaveLength(1);
  });

  it("an organizationId in the payload is a type error and never reaches the subscriber", async () => {
    await emitEvent(ORIGIN, "users.invited", {
      invitationId: "i1",
      email: "a@b.c",
      role: "member",
      // @ts-expect-error the organization comes from the origin, never from the payload
      organizationId: "x",
    });

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: "i1", email: "a@b.c", role: "member" },
      },
    ]);
  });

  it("an origin from eventOrigin of a service-mode context delivers serviceMode true", async () => {
    await emitEvent(
      eventOrigin({
        organizationId: "org-b",
        userId: "super-1",
        orgRole: "owner",
        memberRole: "owner",
        userRole: "superadmin",
        serviceMode: true,
        timezone: "UTC",
        impersonatedBy: null,
      }),
      "users.invited",
      { invitationId: "i3", email: "g@h.i", role: "member" },
    );

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: "org-b",
        actorUserId: "super-1",
        serviceMode: true,
        impersonatedBy: null,
        payload: { invitationId: "i3", email: "g@h.i", role: "member" },
      },
    ]);
  });

  it("an origin from eventOrigin of an impersonation context delivers impersonatedBy to the subscriber", async () => {
    await emitEvent(
      eventOrigin({
        organizationId: "org-a",
        userId: "u-target",
        orgRole: "member",
        memberRole: "member",
        userRole: "user",
        serviceMode: false,
        timezone: "UTC",
        impersonatedBy: "u-admin",
      }),
      "users.invited",
      { invitationId: "i4", email: "j@k.l", role: "member" },
    );

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u-target",
        serviceMode: false,
        impersonatedBy: "u-admin",
        payload: { invitationId: "i4", email: "j@k.l", role: "member" },
      },
    ]);
  });

  it("an origin without impersonatedBy delivers impersonatedBy null", async () => {
    await emitEvent(ORIGIN, "users.invited", {
      invitationId: "i5",
      email: "m@n.o",
      role: "member",
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toHaveProperty("impersonatedBy", null);
  });

  it("an event the subscriber does not listen to is not delivered to it", async () => {
    await emitEvent(ORIGIN, "auth.signed-up", { userId: "u1", email: "a@b.c" });

    expect(received).toEqual([]);
  });

  it("an unknown event name rejects at runtime too", async () => {
    await expect(
      emitEvent(ORIGIN as never, "users.nope" as never, {} as never),
    ).rejects.toMatchObject({
      name: "EventError",
      message: "unknown event: users.nope",
    });
  });

  it("an invalid payload rejects before the subscriber runs", async () => {
    await expect(
      emitEvent(ORIGIN, "users.invited", {
        invitationId: "i1",
        email: "a@b.c",
        role: "boss" as "member",
      }),
    ).rejects.toThrow("invalid payload for users.invited");
    expect(received).toEqual([]);
  });

  it("the bus is built once: repeated emits reach the same subscriber each time", async () => {
    await emitEvent(ORIGIN, "users.invited", {
      invitationId: "i1",
      email: "a@b.c",
      role: "member",
    });
    await emitEvent(
      { organizationId: "org-b", actorUserId: null },
      "users.invited",
      { invitationId: "i2", email: "d@e.f", role: "admin" },
    );

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: "i1", email: "a@b.c", role: "member" },
      },
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.invited",
        scope: "organization",
        organizationId: "org-b",
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: { invitationId: "i2", email: "d@e.f", role: "admin" },
      },
    ]);
  });
});
