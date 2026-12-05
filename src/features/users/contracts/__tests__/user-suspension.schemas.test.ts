import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  BAN_DURATIONS,
  REASON_MAX_LENGTH,
  banDurationSeconds,
  banUserSchema,
  revokeSessionsSchema,
  sendPasswordResetSchema,
  unbanUserSchema,
} from "../user-suspension.schemas";

function firstMessage(result: {
  success: boolean;
  error?: { issues: { message: string }[] };
}): string | undefined {
  return result.error?.issues[0]?.message;
}

describe("constants", () => {
  it("limits the reason to 500 characters", () => {
    expect(REASON_MAX_LENGTH).toBe(500);
  });

  it("offers exactly four durations in order", () => {
    expect([...BAN_DURATIONS]).toEqual(["1d", "7d", "30d", "indefinite"]);
  });
});

describe("banUserSchema", () => {
  it("trims the reason and keeps the duration", () => {
    expect(
      banUserSchema.parse({ userId: "u1", reason: "  spam  ", duration: "7d" }),
    ).toEqual({ userId: "u1", reason: "spam", duration: "7d" });
  });

  it("defaults the duration to indefinite", () => {
    expect(banUserSchema.parse({ userId: "u1", reason: "spam" })).toEqual({
      userId: "u1",
      reason: "spam",
      duration: "indefinite",
    });
  });

  it("rejects a whitespace-only reason with error-reason-required", () => {
    const result = banUserSchema.safeParse({ userId: "u1", reason: "   " });
    expect(result.success).toBe(false);
    expect(firstMessage(result)).toBe("error-reason-required");
  });

  it("rejects an empty reason with error-reason-required", () => {
    const result = banUserSchema.safeParse({ userId: "u1", reason: "" });
    expect(result.success).toBe(false);
    expect(firstMessage(result)).toBe("error-reason-required");
  });

  it("rejects a missing reason", () => {
    expect(banUserSchema.safeParse({ userId: "u1" }).success).toBe(false);
  });

  it("accepts a reason of exactly 500 characters", () => {
    const result = banUserSchema.safeParse({
      userId: "u1",
      reason: "a".repeat(500),
    });
    expect(result.success).toBe(true);
  });

  it("rejects a reason of 501 characters with error-reason-too-long", () => {
    const result = banUserSchema.safeParse({
      userId: "u1",
      reason: "a".repeat(501),
    });
    expect(result.success).toBe(false);
    expect(firstMessage(result)).toBe("error-reason-too-long");
  });

  it("measures the length after trimming", () => {
    const result = banUserSchema.safeParse({
      userId: "u1",
      reason: ` ${"a".repeat(500)} `,
    });
    expect(result.success).toBe(true);
  });

  it("rejects an unknown duration", () => {
    expect(
      banUserSchema.safeParse({ userId: "u1", reason: "spam", duration: "2d" })
        .success,
    ).toBe(false);
  });

  it("rejects an empty userId", () => {
    expect(
      banUserSchema.safeParse({ userId: "", reason: "spam" }).success,
    ).toBe(false);
  });

  it("rejects a missing userId", () => {
    expect(banUserSchema.safeParse({ reason: "spam" }).success).toBe(false);
  });

  it("accepts its own output when parsed a second time", () => {
    const first = banUserSchema.parse({
      userId: "u1",
      reason: "  spam  ",
      duration: "30d",
    });
    expect(banUserSchema.parse(first)).toEqual({
      userId: "u1",
      reason: "spam",
      duration: "30d",
    });
  });

  it("accepts the defaulted output when parsed a second time", () => {
    const first = banUserSchema.parse({ userId: "u1", reason: "spam" });
    expect(banUserSchema.parse(first)).toEqual({
      userId: "u1",
      reason: "spam",
      duration: "indefinite",
    });
  });
});

describe("banDurationSeconds", () => {
  it("maps 1d to 86400 seconds", () => {
    expect(banDurationSeconds("1d")).toBe(86400);
  });

  it("maps 7d to 604800 seconds", () => {
    expect(banDurationSeconds("7d")).toBe(604800);
  });

  it("maps 30d to 2592000 seconds", () => {
    expect(banDurationSeconds("30d")).toBe(2592000);
  });

  it("maps indefinite to null", () => {
    expect(banDurationSeconds("indefinite")).toBeNull();
  });
});

describe.each([
  ["unbanUserSchema", unbanUserSchema],
  ["sendPasswordResetSchema", sendPasswordResetSchema],
  ["revokeSessionsSchema", revokeSessionsSchema],
])("%s", (_name, schema) => {
  it("accepts a userId", () => {
    expect(schema.parse({ userId: "u1" })).toEqual({ userId: "u1" });
  });

  it("rejects an empty object", () => {
    expect(schema.safeParse({}).success).toBe(false);
  });

  it("rejects an empty userId", () => {
    expect(schema.safeParse({ userId: "" }).success).toBe(false);
  });
});

const reasonArbitrary = fc
  .tuple(
    fc.string({ unit: "grapheme-ascii", minLength: 1, maxLength: 20 }),
    fc.string({ unit: fc.constant(" "), maxLength: 5 }),
    fc.string({ unit: fc.constant(" "), maxLength: 5 }),
  )
  .map(([core, lead, trail]) => `${lead}${core}${trail}`)
  .filter((reason) => reason.trim().length >= 1 && reason.trim().length <= 500);

const durationArbitrary = fc.constantFrom("1d", "7d", "30d", "indefinite");

describe("banUserSchema properties", () => {
  test.prop([
    fc.string({ minLength: 1, maxLength: 30 }),
    reasonArbitrary,
    fc.option(durationArbitrary, { nil: undefined }),
  ])(
    "parses idempotently, trims the reason and defaults the duration",
    (userId, reason, duration) => {
      const input =
        duration === undefined
          ? { userId, reason }
          : { userId, reason, duration };
      const once = banUserSchema.parse(input);

      expect(banUserSchema.parse(once)).toEqual(once);
      expect(once.reason).toBe(reason.trim());
      expect(once.duration).toBe(duration ?? "indefinite");
    },
  );
});
