import { describe, expect, it } from "vitest";
import { coreEvents } from "../core-events";

describe.each(["users.password-reset-sent", "users.sessions-revoked"] as const)(
  "%s",
  (name) => {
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
      const parsed = schema.parse({ userId: "u1", email: "a@b.c" });
      expect(parsed).toEqual({ userId: "u1" });
      expect(Object.keys(parsed)).not.toContain("email");
    });

    it("declares exactly userId", () => {
      expect(Object.keys(schema.shape)).toEqual(["userId"]);
    });
  },
);
