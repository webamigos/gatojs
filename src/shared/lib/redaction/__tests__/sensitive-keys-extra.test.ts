import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { isSensitiveKey } from "@/shared/lib/redaction/sensitive-keys";

describe("isSensitiveKey with extra keys", () => {
  it("matches an extra key as a substring of the key", () => {
    expect(isSensitiveKey("customer_iban", ["IBAN"])).toBe(true);
  });

  it("does not match without the extra key", () => {
    expect(isSensitiveKey("customer_iban")).toBe(false);
    expect(isSensitiveKey("customer_iban", [])).toBe(false);
    expect(isSensitiveKey("customer_iban", undefined)).toBe(false);
  });

  it.each([
    ["IBAN", ["iban"]],
    ["iban", ["IBAN"]],
    ["vatId", ["vat_id"]],
    ["VAT-ID", ["vatid"]],
    ["vat_id", ["VAT-ID"]],
    ["x_Vat_Id_y", ["vat-id"]],
  ])("ignores case, dashes and underscores: %s with %j", (key, extra) => {
    expect(isSensitiveKey(key, extra)).toBe(true);
  });

  it("matches when any of several extra keys matches", () => {
    expect(isSensitiveKey("pesel", ["iban", "pesel", "nip"])).toBe(true);
  });

  it("keeps the built-in fragments when extra keys are given", () => {
    expect(isSensitiveKey("password", ["iban"])).toBe(true);
    expect(isSensitiveKey("apiKey", ["iban"])).toBe(true);
  });

  it.each(["name", "id", "keyboard", "ibn"])(
    "does not flag %s for the extra key iban",
    (key) => {
      expect(isSensitiveKey(key, ["iban"])).toBe(false);
    },
  );

  test.prop([fc.stringMatching(/^[bdfghl]{1,6}$/)])(
    "flags any key containing an extra key and not one that lacks it",
    (extra) => {
      expect(isSensitiveKey(`pre_${extra}_post`, [extra])).toBe(true);
      expect(isSensitiveKey("zzz", [extra])).toBe(false);
    },
  );
});
