import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { magicLinkSignupName } from "../magic-link-request";

const FIRST_100 =
  "abcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghijabcdefghij";
const LOCAL_PART_120 = `${FIRST_100}klmnopqrstuvwxyz1234`;

describe("magicLinkSignupName", () => {
  it("is the local part of the address", () => {
    expect(magicLinkSignupName("jan.kowalski@example.com")).toBe(
      "jan.kowalski",
    );
  });

  it("cuts a 120-character local part to its first 100 characters", () => {
    expect(magicLinkSignupName(`${LOCAL_PART_120}@example.com`)).toBe(
      FIRST_100,
    );
  });

  it("keeps a 100-character local part whole", () => {
    expect(magicLinkSignupName(`${FIRST_100}@example.com`)).toBe(FIRST_100);
  });

  test.prop([fc.emailAddress()])(
    "is a non-empty prefix of the address of at most 100 characters without the @",
    (email) => {
      const name = magicLinkSignupName(email);

      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(100);
      expect(name).not.toContain("@");
      expect(email.startsWith(name)).toBe(true);
    },
  );
});
