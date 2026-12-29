import { describe, expect, it } from "vitest";
import { coreEvents } from "../core-events";
import { isUserEventSchema } from "../define-events";

function accepts(name: keyof typeof coreEvents, payload: unknown): boolean {
  return coreEvents[name].safeParse(payload).success;
}

describe("coreEvents", () => {
  it("declares exactly the twenty-seven core events", () => {
    expect(Object.keys(coreEvents).sort()).toEqual([
      "account.backup-code-used",
      "account.backup-codes-regenerated",
      "account.password-changed",
      "account.profile-updated",
      "account.sessions-revoked",
      "account.two-factor-disabled",
      "account.two-factor-enabled",
      "auth.signed-up",
      "organizations.created",
      "organizations.deleted",
      "organizations.member-added",
      "organizations.member-removed",
      "organizations.member-role-changed",
      "organizations.timezone-changed",
      "users.banned",
      "users.impersonation-started",
      "users.impersonation-stopped",
      "users.invitation-accepted",
      "users.invitation-canceled",
      "users.invitation-resent",
      "users.invited",
      "users.password-reset-sent",
      "users.removed",
      "users.role-changed",
      "users.sessions-revoked",
      "users.two-factor-reset",
      "users.unbanned",
    ]);
  });

  it("no core schema declares organizationId", () => {
    for (const schema of Object.values(coreEvents)) {
      expect(Object.keys(schema.shape)).not.toContain("organizationId");
    }
  });

  describe("organizations.timezone-changed", () => {
    it("accepts a change from the app default to a zone", () => {
      expect(
        accepts("organizations.timezone-changed", {
          previous: null,
          timezone: "Europe/Warsaw",
        }),
      ).toBe(true);
    });

    it("accepts a change from a zone back to the app default", () => {
      expect(
        accepts("organizations.timezone-changed", {
          previous: "Europe/Warsaw",
          timezone: null,
        }),
      ).toBe(true);
    });

    it("rejects a payload without previous", () => {
      expect(
        accepts("organizations.timezone-changed", { timezone: "Asia/Tokyo" }),
      ).toBe(false);
    });

    it("rejects a payload without timezone", () => {
      expect(
        accepts("organizations.timezone-changed", { previous: null }),
      ).toBe(false);
    });

    it("rejects a numeric zone", () => {
      expect(
        accepts("organizations.timezone-changed", {
          previous: null,
          timezone: 1,
        }),
      ).toBe(false);
    });

    it("declares exactly previous and timezone", () => {
      expect(
        Object.keys(coreEvents["organizations.timezone-changed"].shape).sort(),
      ).toEqual(["previous", "timezone"]);
    });
  });

  describe("organizations.created", () => {
    it("accepts name, slug and ownerUserId", () => {
      expect(
        accepts("organizations.created", {
          name: "Acme",
          slug: "acme",
          ownerUserId: "u1",
        }),
      ).toBe(true);
    });

    it("rejects a payload without ownerUserId", () => {
      expect(
        accepts("organizations.created", { name: "Acme", slug: "acme" }),
      ).toBe(false);
    });

    it("rejects a numeric name", () => {
      expect(
        accepts("organizations.created", {
          name: 1,
          slug: "acme",
          ownerUserId: "u1",
        }),
      ).toBe(false);
    });

    it("declares exactly name, slug and ownerUserId", () => {
      expect(
        Object.keys(coreEvents["organizations.created"].shape).sort(),
      ).toEqual(["name", "ownerUserId", "slug"]);
    });
  });

  describe("organizations.deleted", () => {
    it("accepts name", () => {
      expect(accepts("organizations.deleted", { name: "Acme" })).toBe(true);
    });

    it("accepts an empty name", () => {
      expect(accepts("organizations.deleted", { name: "" })).toBe(true);
    });

    it("rejects a payload without name", () => {
      expect(accepts("organizations.deleted", {})).toBe(false);
    });

    it("rejects a numeric name", () => {
      expect(accepts("organizations.deleted", { name: 1 })).toBe(false);
    });

    it("rejects a null name", () => {
      expect(accepts("organizations.deleted", { name: null })).toBe(false);
    });

    it("declares exactly name", () => {
      expect(Object.keys(coreEvents["organizations.deleted"].shape)).toEqual([
        "name",
      ]);
    });
  });

  describe("organizations.member-added", () => {
    it.each(["owner", "admin", "member"])("accepts the role %s", (role) => {
      expect(
        accepts("organizations.member-added", {
          memberId: "m1",
          userId: "u2",
          role,
        }),
      ).toBe(true);
    });

    it("rejects a role outside owner, admin, member", () => {
      expect(
        accepts("organizations.member-added", {
          memberId: "m1",
          userId: "u2",
          role: "superadmin",
        }),
      ).toBe(false);
    });

    it("rejects a payload without memberId", () => {
      expect(
        accepts("organizations.member-added", { userId: "u2", role: "member" }),
      ).toBe(false);
    });
  });

  describe("organizations.member-removed", () => {
    it.each(["owner", "admin", "member"])(
      "accepts memberId, userId and the role %s",
      (role) => {
        expect(
          accepts("organizations.member-removed", {
            memberId: "m1",
            userId: "u2",
            role,
          }),
        ).toBe(true);
      },
    );

    it("rejects a payload without role", () => {
      expect(
        accepts("organizations.member-removed", {
          memberId: "m1",
          userId: "u2",
        }),
      ).toBe(false);
    });

    it("accepts a stored role outside the declared roles, since the removed member may hold a removed role", () => {
      expect(
        accepts("organizations.member-removed", {
          memberId: "m1",
          userId: "u2",
          role: "superadmin",
        }),
      ).toBe(true);
    });

    it("rejects a non-string role", () => {
      expect(
        accepts("organizations.member-removed", {
          memberId: "m1",
          userId: "u2",
          role: 1,
        }),
      ).toBe(false);
    });

    it("rejects a payload without userId", () => {
      expect(
        accepts("organizations.member-removed", {
          memberId: "m1",
          role: "member",
        }),
      ).toBe(false);
    });

    it("declares exactly memberId, userId and role", () => {
      expect(
        Object.keys(coreEvents["organizations.member-removed"].shape).sort(),
      ).toEqual(["memberId", "role", "userId"]);
    });
  });

  describe("organizations.member-role-changed", () => {
    it("accepts previousRole member and role admin", () => {
      expect(
        accepts("organizations.member-role-changed", {
          memberId: "m1",
          userId: "u2",
          previousRole: "member",
          role: "admin",
        }),
      ).toBe(true);
    });

    it("accepts a previousRole that is not a declared role, since a stored role may have been removed", () => {
      expect(
        accepts("organizations.member-role-changed", {
          memberId: "m1",
          userId: "u2",
          previousRole: "guest",
          role: "admin",
        }),
      ).toBe(true);
    });

    it("rejects a role outside the declared organization roles", () => {
      expect(
        accepts("organizations.member-role-changed", {
          memberId: "m1",
          userId: "u2",
          previousRole: "member",
          role: "guest",
        }),
      ).toBe(false);
    });

    it("rejects a payload without previousRole", () => {
      expect(
        accepts("organizations.member-role-changed", {
          memberId: "m1",
          userId: "u2",
          role: "admin",
        }),
      ).toBe(false);
    });
  });

  describe("users.invited", () => {
    it("accepts invitationId, email and role", () => {
      expect(
        accepts("users.invited", {
          invitationId: "i1",
          email: "a@b.c",
          role: "member",
        }),
      ).toBe(true);
    });

    it("rejects the role boss", () => {
      expect(
        accepts("users.invited", {
          invitationId: "i1",
          email: "a@b.c",
          role: "boss",
        }),
      ).toBe(false);
    });

    it("rejects a payload without email", () => {
      expect(
        accepts("users.invited", { invitationId: "i1", role: "member" }),
      ).toBe(false);
    });
  });

  describe("users.invitation-resent", () => {
    const resent: Record<string, { safeParse(value: unknown): object }> =
      coreEvents;

    it.each([
      [{ invitationId: "i1", email: "a@b.c", role: "member" }, true],
      [{ invitationId: "i1", email: "a@b.c", role: "boss" }, false],
      [{ invitationId: "i1", role: "member" }, false],
      [{ email: "a@b.c", role: "member" }, false],
      [{ invitationId: "i1", email: "a@b.c" }, false],
    ])("the payload %j is valid: %s", (payload, valid) => {
      expect(resent["users.invitation-resent"]).toBeDefined();
      expect(
        resent["users.invitation-resent"]?.safeParse(payload),
      ).toMatchObject({ success: valid });
    });
  });

  describe("users.invitation-accepted", () => {
    it("accepts invitationId and userId", () => {
      expect(
        accepts("users.invitation-accepted", {
          invitationId: "i1",
          userId: "u2",
        }),
      ).toBe(true);
    });

    it("rejects a payload without userId", () => {
      expect(accepts("users.invitation-accepted", { invitationId: "i1" })).toBe(
        false,
      );
    });
  });

  describe("users.invitation-canceled", () => {
    it("accepts invitationId", () => {
      expect(accepts("users.invitation-canceled", { invitationId: "i1" })).toBe(
        true,
      );
    });

    it("rejects an empty payload", () => {
      expect(accepts("users.invitation-canceled", {})).toBe(false);
    });
  });

  describe("auth.signed-up", () => {
    it("accepts userId and email", () => {
      expect(accepts("auth.signed-up", { userId: "u1", email: "a@b.c" })).toBe(
        true,
      );
    });

    it("rejects a payload without email", () => {
      expect(accepts("auth.signed-up", { userId: "u1" })).toBe(false);
    });
  });

  describe("account.sessions-revoked", () => {
    it("accepts userId and whether the current session was kept", () => {
      expect(
        accepts("account.sessions-revoked", {
          userId: "u1",
          currentSessionKept: false,
        }),
      ).toBe(true);
    });

    it("rejects a payload without currentSessionKept", () => {
      expect(accepts("account.sessions-revoked", { userId: "u1" })).toBe(false);
    });

    it("rejects a currentSessionKept that is not a boolean", () => {
      expect(
        accepts("account.sessions-revoked", {
          userId: "u1",
          currentSessionKept: "no",
        }),
      ).toBe(false);
    });

    it("is a user event", () => {
      expect(isUserEventSchema(coreEvents["account.sessions-revoked"])).toBe(
        true,
      );
    });
  });
});
