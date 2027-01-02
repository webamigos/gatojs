import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  ADDRESS,
  KEY,
  MALFORMED_ADDRESSES,
  ORG_A,
  ORG_B,
  ORG_B_IN_ADDRESS,
  OTHER_KEY,
} from "../../__tests__/inquiries-data";
import { createFormKey, formAddress, readFormAddress } from "../form-address";

const NIL = "00000000-0000-0000-0000-000000000000";
const BASE64URL =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const anyUuid = fc.stringMatching(
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
);
const anyKey = fc.stringMatching(/^[A-Za-z0-9_-]{21}[AQgw]$/);

describe("a new key of a form", () => {
  it("is 16 bytes in 22 characters that fit an address", () => {
    expect(createFormKey()).toMatch(/^[A-Za-z0-9_-]{21}[AQgw]$/);
  });

  it("is random from its first to its last character", () => {
    const keys = Array.from({ length: 200 }, createFormKey);

    expect(new Set(keys.map((key) => key.slice(0, 10))).size).toBe(200);
    expect(new Set(keys.map((key) => key.slice(11, 21))).size).toBe(200);
    expect(new Set(keys.map((key) => key.slice(21))).size).toBe(4);
  });
});

describe("the address of a form", () => {
  it.each([
    [ORG_A, KEY, "AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_AAAAAAAAAAAAAA"],
    [ORG_B, OTHER_KEY, "AZCgAAAAcACAAAAAAAAACwk7Rz-Qw_AAAAAAAAAAAAAQ"],
    [NIL, KEY, "AAAAAAAAAAAAAAAAAAAAAAk7Rz-Qw_AAAAAAAAAAAAAA"],
    [
      "ffffffff-ffff-ffff-ffff-ffffffffffff",
      KEY,
      "_____________________wk7Rz-Qw_AAAAAAAAAAAAAA",
    ],
  ])("of %s with the key %s is %s", (organizationId, key, address) => {
    expect(formAddress({ organizationId, key })).toBe(address);
    expect(readFormAddress(address)).toEqual({ organizationId, key });
  });

  test.prop([anyUuid, anyKey])(
    "has 44 characters and gives back the organization and the key",
    (organizationId, key) => {
      const address = formAddress({ organizationId, key });

      expect(address).toMatch(/^[A-Za-z0-9_-]{44}$/);
      expect(readFormAddress(address)).toEqual({ organizationId, key });
    },
  );

  it("names another organization when only its part is different", () => {
    expect(readFormAddress(`${ORG_B_IN_ADDRESS}${KEY}`)).toEqual({
      organizationId: ORG_B,
      key: KEY,
    });
  });
});

describe("a text that is not an address", () => {
  it.each(MALFORMED_ADDRESSES)("is null for %s", (_label, value) => {
    expect(readFormAddress(value)).toBeNull();
  });

  it.each([..."BCDEFGHIJKLMNOP"])(
    "is null when the nil organization ends with %s and not with A",
    (last) => {
      expect(readFormAddress(`${"A".repeat(21)}${last}${KEY}`)).toBeNull();
    },
  );

  test.prop([
    fc.nat({ max: 43 }),
    fc
      .string({ unit: "binary", minLength: 1, maxLength: 1 })
      .filter((character) => !BASE64URL.includes(character)),
  ])("is null with one wrong character anywhere", (index, character) => {
    expect(
      readFormAddress(
        `${ADDRESS.slice(0, index)}${character}${ADDRESS.slice(index + 1)}`,
      ),
    ).toBeNull();
  });

  test.prop([fc.anything()])("never makes reading throw", (value) => {
    expect(() => readFormAddress(value)).not.toThrow();
  });
});
