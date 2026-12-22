// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

const { mockLogger, ROLES_OF_F } = vi.hoisted(() => ({
  mockLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
  ROLES_OF_F: {
    organizationRoles: {
      accountant: {
        base: "member",
        label: { en: "Accountant", pl: "Księgowy" },
        permissions: [],
      },
      "office-admin": {
        base: "admin",
        label: { en: "Office admin", pl: "Administrator biura" },
        permissions: [],
      },
      "files-admin": {
        base: "admin",
        label: { en: "Files admin", pl: "Administrator plików" },
        permissions: [],
      },
      "trusted-admin": {
        base: "admin",
        label: { en: "Trusted admin", pl: "Zaufany administrator" },
        permissions: [],
        ownerOnly: true,
      },
    },
  },
}));

vi.mock("@/gato.config", () => ({ default: ROLES_OF_F }));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));

import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { coreEvents } from "../core-events";
import { EventError, type DomainEvent } from "../define-events";
import { createEventBus, type EventBus } from "../event-bus";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const ORIGIN = { organizationId: "org-a", actorUserId: "u1" };

const DECLARED_UNDER_F = [
  "owner",
  "admin",
  "member",
  "accountant",
  "office-admin",
  "files-admin",
  "trusted-admin",
];

const ROLE_EVENTS = [
  "organizations.member-added",
  "organizations.member-removed",
  "organizations.member-role-changed",
  "users.invited",
] as const;

type RoleEventName = (typeof ROLE_EVENTS)[number];

const DECLARED_ROLE_EVENTS = [
  "organizations.member-added",
  "organizations.member-role-changed",
  "users.invited",
] as const;

function memberRemoved(role: unknown) {
  return { memberId: "m1", userId: "u2", role };
}

function payloadWithRole(
  name: RoleEventName,
  role: unknown,
): Record<string, unknown> {
  if (name === "users.invited") {
    return { invitationId: "i1", email: "a@example.com", role };
  }
  if (name === "organizations.member-role-changed") {
    return { memberId: "m1", userId: "u2", previousRole: "member", role };
  }
  return { memberId: "m1", userId: "u2", role };
}

function roleChanged(previousRole: unknown, role: unknown) {
  return { memberId: "m1", userId: "u2", previousRole, role };
}

const received: DomainEvent[] = [];
const recorded: { kind: string; data: Record<string, unknown> }[] = [];

function probeBus(): EventBus {
  return createEventBus({
    core: coreEvents,
    events: [],
    subscribers: [
      {
        module: "probe",
        value: Object.fromEntries(
          ROLE_EVENTS.map((name, index) => [
            name,
            {
              id: `probe.listener-${index}`,
              run: (event: DomainEvent) => {
                received.push(event);
              },
            },
          ]),
        ),
      },
    ] as unknown as Parameters<typeof createEventBus>[0]["subscribers"],
  });
}

function eventEntries() {
  return recorded.filter((entry) => entry.kind === "event");
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => "delivered",
    (error: unknown) => error,
  );
}

beforeEach(() => {
  received.length = 0;
  recorded.length = 0;
  mockLogger.error.mockReset();
  installDevtoolsSink(
    {
      record: (kind, data) => {
        recorded.push({ kind, data: data as Record<string, unknown> });
      },
    },
    vi.fn(),
  );
});

afterEach(() => {
  removeDevtoolsSink();
});

describe("core events under a config with custom organization roles", () => {
  it("delivers a role change from member to the custom role accountant with exactly that payload", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-role-changed",
      roleChanged("member", "accountant"),
    );

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-role-changed",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          memberId: "m1",
          userId: "u2",
          previousRole: "member",
          role: "accountant",
        },
      },
    ]);
  });

  it("delivers a role change whose previous role is no longer declared", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-role-changed",
      roleChanged("gone", "member"),
    );

    expect(received.map((event) => event.payload)).toEqual([
      { memberId: "m1", userId: "u2", previousRole: "gone", role: "member" },
    ]);
  });

  it("delivers a role change whose previous role is a legacy comma list", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-role-changed",
      roleChanged("admin,member", "member"),
    );

    expect(received.map((event) => event.payload)).toEqual([
      {
        memberId: "m1",
        userId: "u2",
        previousRole: "admin,member",
        role: "member",
      },
    ]);
  });

  it("delivers a role change from an empty stored role to member with previousRole kept empty", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-role-changed",
      roleChanged("", "member"),
    );

    expect(received.map((event) => event.payload)).toEqual([
      { memberId: "m1", userId: "u2", previousRole: "", role: "member" },
    ]);
  });

  it("delivers a previous role of exactly 64 characters", async () => {
    const previousRole = "r".repeat(64);

    await probeBus().emit(
      ORIGIN,
      "organizations.member-role-changed",
      roleChanged(previousRole, "member"),
    );

    expect(received).toHaveLength(1);
    expect(eventEntries()[0]?.data.rejected).toBeNull();
  });

  it("rejects a previous role of 65 characters as an invalid payload and runs no subscriber", async () => {
    const failure = await rejection(
      probeBus().emit(
        ORIGIN,
        "organizations.member-role-changed",
        roleChanged("r".repeat(65), "member"),
      ),
    );

    expect(failure).toBeInstanceOf(EventError);
    expect((failure as Error).message).toBe(
      "invalid payload for organizations.member-role-changed",
    );
    expect(received).toEqual([]);
    expect(eventEntries()).toHaveLength(1);
    expect(eventEntries()[0]?.data).toMatchObject({
      name: "organizations.member-role-changed",
      rejected: "invalid-payload",
      subscribers: [],
    });
  });

  it("rejects a previous role that is not a string", async () => {
    const failure = await rejection(
      probeBus().emit(
        ORIGIN,
        "organizations.member-role-changed",
        roleChanged(3, "member"),
      ),
    );

    expect(failure).toBeInstanceOf(EventError);
    expect(received).toEqual([]);
  });

  it("rejects a role change to the undeclared role gone, records invalid-payload and runs no subscriber", async () => {
    const failure = await rejection(
      probeBus().emit(
        ORIGIN,
        "organizations.member-role-changed",
        roleChanged("member", "gone"),
      ),
    );

    expect(failure).toBeInstanceOf(EventError);
    expect((failure as Error).message).toBe(
      "invalid payload for organizations.member-role-changed",
    );
    expect(received).toEqual([]);
    expect(eventEntries()).toHaveLength(1);
    expect(eventEntries()[0]?.data).toMatchObject({
      name: "organizations.member-role-changed",
      organizationId: "org-a",
      rejected: "invalid-payload",
      subscribers: [],
    });
  });

  it("rejects organizations.member-added with the comma list admin,member", async () => {
    const failure = await rejection(
      probeBus().emit(
        ORIGIN,
        "organizations.member-added",
        payloadWithRole("organizations.member-added", "admin,member"),
      ),
    );

    expect(failure).toBeInstanceOf(EventError);
    expect(received).toEqual([]);
    expect(eventEntries()[0]?.data).toMatchObject({
      name: "organizations.member-added",
      rejected: "invalid-payload",
    });
  });

  it("delivers users.invited with the owner-only custom role trusted-admin", async () => {
    await probeBus().emit(ORIGIN, "users.invited", {
      invitationId: "i1",
      email: "a@example.com",
      role: "trusted-admin",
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
        payload: {
          invitationId: "i1",
          email: "a@example.com",
          role: "trusted-admin",
        },
      },
    ]);
  });

  it("delivers organizations.member-added with the custom role accountant", async () => {
    await probeBus().emit(ORIGIN, "organizations.member-added", {
      memberId: "m1",
      userId: "u2",
      role: "accountant",
    });

    expect(received.map((event) => event.payload)).toEqual([
      { memberId: "m1", userId: "u2", role: "accountant" },
    ]);
  });

  it("delivers organizations.member-removed with the custom role files-admin", async () => {
    await probeBus().emit(ORIGIN, "organizations.member-removed", {
      memberId: "m1",
      userId: "u2",
      role: "files-admin",
    });

    expect(received.map((event) => event.payload)).toEqual([
      { memberId: "m1", userId: "u2", role: "files-admin" },
    ]);
  });

  it("delivers a role change from the custom role office-admin back to admin", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-role-changed",
      roleChanged("office-admin", "admin"),
    );

    expect(received.map((event) => event.payload)).toEqual([
      {
        memberId: "m1",
        userId: "u2",
        previousRole: "office-admin",
        role: "admin",
      },
    ]);
  });

  it.each(DECLARED_ROLE_EVENTS)(
    "%s rejects the undeclared role gone",
    async (name) => {
      const failure = await rejection(
        probeBus().emit(ORIGIN, name, payloadWithRole(name, "gone")),
      );

      expect(failure).toBeInstanceOf(EventError);
      expect(received).toEqual([]);
    },
  );

  it.each(DECLARED_ROLE_EVENTS)("%s rejects an empty role", async (name) => {
    const failure = await rejection(
      probeBus().emit(ORIGIN, name, payloadWithRole(name, "")),
    );

    expect(failure).toBeInstanceOf(EventError);
    expect(received).toEqual([]);
  });

  it.each(DECLARED_ROLE_EVENTS)(
    "%s rejects the comma list admin,member",
    async (name) => {
      const failure = await rejection(
        probeBus().emit(ORIGIN, name, payloadWithRole(name, "admin,member")),
      );

      expect(failure).toBeInstanceOf(EventError);
      expect(received).toEqual([]);
    },
  );

  it.each(DECLARED_ROLE_EVENTS)(
    "%s rejects the global role superadmin",
    async (name) => {
      const failure = await rejection(
        probeBus().emit(ORIGIN, name, payloadWithRole(name, "superadmin")),
      );

      expect(failure).toBeInstanceOf(EventError);
    },
  );

  it.each(ROLE_EVENTS)(
    "%s rejects a role that is not a string",
    async (name) => {
      const failure = await rejection(
        probeBus().emit(ORIGIN, name, payloadWithRole(name, 1)),
      );

      expect(failure).toBeInstanceOf(EventError);
    },
  );

  it.each(
    ROLE_EVENTS.flatMap((name) =>
      ["accountant", "office-admin", "files-admin", "trusted-admin"].map(
        (role) => [name, role] as const,
      ),
    ),
  )("%s accepts the custom role %s", (name, role) => {
    expect(
      coreEvents[name].safeParse(payloadWithRole(name, role)).success,
    ).toBe(true);
  });

  it.each(
    ROLE_EVENTS.flatMap((name) =>
      ["owner", "admin", "member"].map((role) => [name, role] as const),
    ),
  )("%s still accepts the built-in role %s", (name, role) => {
    expect(
      coreEvents[name].safeParse(payloadWithRole(name, role)).success,
    ).toBe(true);
  });

  it.each(DECLARED_ROLE_EVENTS)(
    "%s rejects the custom role name with a trailing space",
    async (name) => {
      const failure = await rejection(
        probeBus().emit(ORIGIN, name, payloadWithRole(name, "accountant ")),
      );

      expect(failure).toBeInstanceOf(EventError);
      expect(received).toEqual([]);
    },
  );

  it("rejects the label of a custom role in place of its name", () => {
    expect(
      coreEvents["organizations.member-added"].safeParse({
        memberId: "m1",
        userId: "u2",
        role: "Accountant",
      }).success,
    ).toBe(false);
  });
});

describe("role field invariants under a config with custom organization roles", () => {
  test.prop([
    fc.constantFrom(...DECLARED_ROLE_EVENTS),
    fc.string().filter((value) => !DECLARED_UNDER_F.includes(value)),
  ])(
    "every declared-role field rejects a string that is not a declared role",
    (name, role) => {
      expect(
        coreEvents[name].safeParse(payloadWithRole(name, role)).success,
      ).toBe(false);
    },
  );

  test.prop([fc.string({ maxLength: 64 })])(
    "previousRole accepts any string of at most 64 characters",
    (previousRole) => {
      expect(
        coreEvents["organizations.member-role-changed"].safeParse(
          roleChanged(previousRole, "member"),
        ).success,
      ).toBe(true);
    },
  );

  test.prop([fc.string({ minLength: 65, maxLength: 300 })])(
    "previousRole rejects any string longer than 64 characters",
    (previousRole) => {
      expect(
        coreEvents["organizations.member-role-changed"].safeParse(
          roleChanged(previousRole, "member"),
        ).success,
      ).toBe(false);
    },
  );
});

describe("organizations.member-removed describes the stored role being removed", () => {
  it("delivers the undeclared stored role gone", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-removed",
      memberRemoved("gone"),
    );

    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "organizations.member-removed",
        scope: "organization",
        organizationId: "org-a",
        actorUserId: "u1",
        serviceMode: false,
        impersonatedBy: null,
        payload: { memberId: "m1", userId: "u2", role: "gone" },
      },
    ]);
    expect(eventEntries()[0]?.data.rejected).toBeNull();
  });

  it("delivers an empty stored role", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-removed",
      memberRemoved(""),
    );

    expect(received.map((event) => event.payload)).toEqual([
      { memberId: "m1", userId: "u2", role: "" },
    ]);
  });

  it("delivers a legacy comma list stored role", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-removed",
      memberRemoved("admin,member"),
    );

    expect(received.map((event) => event.payload)).toEqual([
      { memberId: "m1", userId: "u2", role: "admin,member" },
    ]);
  });

  it("delivers a stored role of exactly 64 characters", async () => {
    await probeBus().emit(
      ORIGIN,
      "organizations.member-removed",
      memberRemoved("r".repeat(64)),
    );

    expect(received).toHaveLength(1);
  });

  it("rejects a stored role of 65 characters as an invalid payload and runs no subscriber", async () => {
    const failure = await rejection(
      probeBus().emit(
        ORIGIN,
        "organizations.member-removed",
        memberRemoved("r".repeat(65)),
      ),
    );

    expect(failure).toBeInstanceOf(EventError);
    expect((failure as Error).message).toBe(
      "invalid payload for organizations.member-removed",
    );
    expect(received).toEqual([]);
    expect(eventEntries()).toHaveLength(1);
    expect(eventEntries()[0]?.data).toMatchObject({
      name: "organizations.member-removed",
      rejected: "invalid-payload",
      subscribers: [],
    });
  });

  it("still rejects organizations.member-added with the undeclared role gone", async () => {
    const failure = await rejection(
      probeBus().emit(ORIGIN, "organizations.member-added", {
        memberId: "m1",
        userId: "u2",
        role: "gone",
      }),
    );

    expect(failure).toBeInstanceOf(EventError);
    expect(received).toEqual([]);
    expect(eventEntries()[0]?.data).toMatchObject({
      name: "organizations.member-added",
      rejected: "invalid-payload",
    });
  });

  test.prop([fc.string({ maxLength: 64 })])(
    "member-removed accepts any stored role of at most 64 characters",
    (role) => {
      expect(
        coreEvents["organizations.member-removed"].safeParse(
          memberRemoved(role),
        ).success,
      ).toBe(true);
    },
  );

  test.prop([fc.string({ minLength: 65, maxLength: 300 })])(
    "member-removed rejects any stored role longer than 64 characters",
    (role) => {
      expect(
        coreEvents["organizations.member-removed"].safeParse(
          memberRemoved(role),
        ).success,
      ).toBe(false);
    },
  );
});
