import { describe, expect, it } from "vitest";
import { coreEvents } from "../core-events";

describe("users.banned", () => {
  const schema = coreEvents["users.banned"];

  it("accepts an indefinite suspension with a null expiry", () => {
    expect(
      schema.safeParse({ userId: "u1", reason: "spam", expiresAt: null })
        .success,
    ).toBe(true);
  });

  it("accepts a timed suspension with an ISO expiry", () => {
    expect(
      schema.safeParse({
        userId: "u1",
        reason: "spam",
        expiresAt: "2026-12-05T10:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("rejects a payload without reason", () => {
    expect(schema.safeParse({ userId: "u1", expiresAt: null }).success).toBe(
      false,
    );
  });

  it("rejects a payload without userId", () => {
    expect(schema.safeParse({ reason: "spam", expiresAt: null }).success).toBe(
      false,
    );
  });

  it("rejects a payload without expiresAt", () => {
    expect(schema.safeParse({ userId: "u1", reason: "spam" }).success).toBe(
      false,
    );
  });

  it("rejects a Date expiry", () => {
    expect(
      schema.safeParse({
        userId: "u1",
        reason: "spam",
        expiresAt: new Date("2026-12-05T10:00:00.000Z"),
      }).success,
    ).toBe(false);
  });

  it("strips an email key from the parsed payload", () => {
    const parsed = schema.parse({
      userId: "u1",
      reason: "spam",
      expiresAt: null,
      email: "a@b.c",
    });
    expect(parsed).toEqual({ userId: "u1", reason: "spam", expiresAt: null });
    expect(Object.keys(parsed)).not.toContain("email");
  });

  it("declares exactly userId, reason and expiresAt", () => {
    expect(Object.keys(schema.shape).sort()).toEqual([
      "expiresAt",
      "reason",
      "userId",
    ]);
  });
});

describe.each([
  "users.unbanned",
  "users.password-reset-sent",
  "users.sessions-revoked",
] as const)("%s", (name) => {
  const schema = coreEvents[name];

  it("accepts a userId", () => {
    expect(schema.safeParse({ userId: "u1" }).success).toBe(true);
  });

  it("rejects a payload without userId", () => {
    expect(schema.safeParse({}).success).toBe(false);
  });

  it("rejects a numeric userId", () => {
    expect(schema.safeParse({ userId: 1 }).success).toBe(false);
  });

  it("strips an email key from the parsed payload", () => {
    expect(schema.parse({ userId: "u1", email: "a@b.c" })).toEqual({
      userId: "u1",
    });
  });

  it("declares exactly userId", () => {
    expect(Object.keys(schema.shape)).toEqual(["userId"]);
  });
});
