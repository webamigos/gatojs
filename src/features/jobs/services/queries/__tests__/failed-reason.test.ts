import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  FAILED_REASON_MAX_LENGTH,
  truncateFailedReason,
} from "../failed-reason";

describe("truncateFailedReason", () => {
  it("caps the limit at 500 characters", () => {
    expect(FAILED_REASON_MAX_LENGTH).toBe(500);
  });

  it("cuts a 2000 character reason to its first 500 characters", () => {
    expect(truncateFailedReason("x".repeat(2000))).toBe("x".repeat(500));
  });

  it("cuts a 501 character reason to 500 characters", () => {
    expect(truncateFailedReason("x".repeat(501))).toBe("x".repeat(500));
  });

  it("keeps a reason of exactly 500 characters unchanged", () => {
    expect(truncateFailedReason("x".repeat(500))).toBe("x".repeat(500));
  });

  it("keeps a reason of 499 characters unchanged", () => {
    expect(truncateFailedReason("x".repeat(499))).toBe("x".repeat(499));
  });

  it("keeps the leading characters, not the trailing ones", () => {
    expect(truncateFailedReason(`${"a".repeat(500)}${"b".repeat(10)}`)).toBe(
      "a".repeat(500),
    );
  });

  it("keeps a short reason unchanged", () => {
    expect(truncateFailedReason("boom")).toBe("boom");
  });

  it("turns null into an empty string", () => {
    expect(truncateFailedReason(null)).toBe("");
  });

  it("turns undefined into an empty string", () => {
    expect(truncateFailedReason(undefined)).toBe("");
  });

  it("turns an empty string into an empty string", () => {
    expect(truncateFailedReason("")).toBe("");
  });

  test.prop([fc.string({ minLength: 501, maxLength: 3000 })])(
    "a longer reason becomes a 500 character prefix of itself",
    (reason) => {
      const result = truncateFailedReason(reason);
      expect(result.length).toBe(500);
      expect(reason.startsWith(result)).toBe(true);
    },
  );

  test.prop([fc.string({ maxLength: 500 })])(
    "a reason of at most 500 characters is returned unchanged",
    (reason) => {
      expect(truncateFailedReason(reason)).toBe(reason);
    },
  );
});
