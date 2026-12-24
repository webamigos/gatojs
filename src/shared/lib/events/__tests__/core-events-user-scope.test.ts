import { describe, expect, it } from "vitest";
import { coreEvents } from "../core-events";
import { isUserEventSchema, type EventMap } from "../define-events";

const declared: EventMap = coreEvents;

function accepts(name: string, payload: unknown): boolean {
  const schema = declared[name];
  if (schema === undefined) {
    throw new Error(`core event not declared: ${name}`);
  }
  return schema.safeParse(payload).success;
}

describe("core user events", () => {
  it.each([
    ["account.profile-updated", ["fields", "userId"]],
    ["account.password-changed", ["method", "otherSessionsRevoked", "userId"]],
    ["users.role-changed", ["previousRole", "role", "userId"]],
    ["users.banned", ["expiresAt", "reason", "userId"]],
    ["users.unbanned", ["userId"]],
    ["users.removed", ["userId"]],
    ["users.sessions-revoked", ["userId"]],
    ["users.password-reset-sent", ["userId"]],
  ])("%s is user-scoped and declares exactly %j", (name, keys) => {
    expect(declared).toHaveProperty([name]);
    expect(isUserEventSchema(declared[name])).toBe(true);
    expect(Object.keys(declared[name].shape).sort()).toEqual(keys);
  });

  it.each([
    "users.invited",
    "users.invitation-accepted",
    "users.invitation-canceled",
    "users.invitation-resent",
    "users.impersonation-started",
    "users.impersonation-stopped",
  ])("%s stays an organization event", (name) => {
    expect(declared).toHaveProperty([name]);
    expect(isUserEventSchema(declared[name])).toBe(false);
  });

  it.each([
    [{ userId: "u-1", fields: ["name"] }, true],
    [{ userId: "u-1", fields: ["name", "image"] }, true],
    [{ userId: "u-1", fields: [] }, false],
    [{ userId: "u-1", fields: "name" }, false],
    [{ userId: "u-1", fields: [1] }, false],
    [{ userId: "u-1" }, false],
    [{ fields: ["name"] }, false],
  ])("account.profile-updated with %j is valid: %s", (payload, valid) => {
    expect(accepts("account.profile-updated", payload)).toBe(valid);
  });

  it("account.profile-updated drops a profile value sent beside the field names", () => {
    expect(declared).toHaveProperty(["account.profile-updated"]);
    expect(
      declared["account.profile-updated"].parse({
        userId: "u-1",
        fields: ["name"],
        name: "Anna",
      }),
    ).toEqual({ userId: "u-1", fields: ["name"] });
  });

  it.each([
    [{ userId: "u-1", method: "change", otherSessionsRevoked: true }, true],
    [{ userId: "u-1", method: "reset", otherSessionsRevoked: false }, true],
    [{ userId: "u-1", method: "welcome", otherSessionsRevoked: true }, false],
    [{ userId: "u-1", method: "change" }, false],
    [{ userId: "u-1", method: "change", otherSessionsRevoked: "yes" }, false],
    [{ method: "change", otherSessionsRevoked: true }, false],
  ])("account.password-changed with %j is valid: %s", (payload, valid) => {
    expect(accepts("account.password-changed", payload)).toBe(valid);
  });

  it.each([
    [{ userId: "u-1", previousRole: "user", role: "admin" }, true],
    [{ userId: "u-1", previousRole: "admin", role: "superadmin" }, true],
    [{ userId: "u-1", previousRole: "superadmin", role: "user" }, true],
    [{ userId: "u-1", previousRole: "user", role: "member" }, false],
    [{ userId: "u-1", previousRole: "owner", role: "admin" }, false],
    [{ userId: "u-1", role: "admin" }, false],
    [{ userId: "u-1", previousRole: "user" }, false],
    [{ previousRole: "user", role: "admin" }, false],
  ])("users.role-changed with %j is valid: %s", (payload, valid) => {
    expect(accepts("users.role-changed", payload)).toBe(valid);
  });
});
