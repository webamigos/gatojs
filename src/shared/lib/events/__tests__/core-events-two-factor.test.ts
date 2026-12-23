import { describe, expect, it } from "vitest";
import { coreEvents } from "../core-events";
import { isUserEventSchema, type EventMap } from "../define-events";

const declared: EventMap = coreEvents;

function accepts(name: string, payload: unknown): boolean {
  expect(declared).toHaveProperty([name]);
  return declared[name].safeParse(payload).success;
}

describe("two-factor events", () => {
  it.each([
    ["account.two-factor-enabled", ["userId"]],
    ["account.two-factor-disabled", ["userId"]],
    ["account.backup-codes-regenerated", ["userId"]],
    ["account.backup-code-used", ["remaining", "userId"]],
    ["users.two-factor-reset", ["userId"]],
  ])("%s is user-scoped and declares exactly %j", (name, keys) => {
    expect(declared).toHaveProperty([name]);
    expect(isUserEventSchema(declared[name])).toBe(true);
    expect(Object.keys(declared[name].shape).sort()).toEqual(keys);
  });

  it.each([
    "account.two-factor-enabled",
    "account.two-factor-disabled",
    "account.backup-codes-regenerated",
    "users.two-factor-reset",
  ])("%s takes a user id and drops everything else", (name) => {
    expect(accepts(name, {})).toBe(false);
    expect(accepts(name, { userId: 1 })).toBe(false);
    expect(
      declared[name].parse({ userId: "u-1", backupCodes: ["aB3dE-fG7hJ"] }),
    ).toEqual({ userId: "u-1" });
  });

  it.each([
    [{ userId: "u-1", remaining: 9 }, true],
    [{ userId: "u-1", remaining: 0 }, true],
    [{ userId: "u-1", remaining: -1 }, false],
    [{ userId: "u-1", remaining: 1.5 }, false],
    [{ userId: "u-1", remaining: "1" }, false],
    [{ userId: "u-1", remaining: null }, false],
    [{ userId: "u-1" }, false],
    [{ remaining: 1 }, false],
  ])("account.backup-code-used with %j is valid: %s", (payload, valid) => {
    expect(accepts("account.backup-code-used", payload)).toBe(valid);
  });

  it("account.backup-code-used drops the code itself", () => {
    expect(declared).toHaveProperty(["account.backup-code-used"]);
    expect(
      declared["account.backup-code-used"].parse({
        userId: "u-1",
        remaining: 1,
        code: "aB3dE-fG7hJ",
      }),
    ).toEqual({ userId: "u-1", remaining: 1 });
  });
});
