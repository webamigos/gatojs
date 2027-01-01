import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  MALFORMED_TOKENS,
  ORG_A,
  ORG_A_IN_TOKEN,
  ORG_B,
  ORG_B_IN_TOKEN,
  OTHER_SECRET_HASH,
  SECRET,
  SECRET_HASH,
  TOKEN,
  WRONG_TOKEN,
} from "../../__tests__/share-links-fixture";
import { createToken, readToken } from "../token";

const NIL = "00000000-0000-0000-0000-000000000000";
const BASE64URL =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const anyUuid = fc.stringMatching(
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
);

describe("a new token", () => {
  it("is 65 characters: the organization and a secret, without a separator", () => {
    const { token, tokenHash } = createToken(ORG_A);

    expect(token).toMatch(/^[A-Za-z0-9_-]{65}$/);
    expect(token.slice(0, 22)).toBe("AZCgAAAAcACAAAAAAAAACg");
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    [NIL, "AAAAAAAAAAAAAAAAAAAAAA"],
    ["ffffffff-ffff-ffff-ffff-ffffffffffff", "_____________________w"],
    [ORG_B, "AZCgAAAAcACAAAAAAAAACw"],
  ])("of %s starts with %s", (organizationId, start) => {
    expect(createToken(organizationId).token.slice(0, 22)).toBe(start);
  });

  it("has another secret each time", () => {
    const made = Array.from({ length: 200 }, () => createToken(ORG_A));

    expect(new Set(made.map(({ token }) => token.slice(22))).size).toBe(200);
    expect(new Set(made.map(({ token }) => token.slice(22, 32))).size).toBe(
      200,
    );
    expect(new Set(made.map(({ token }) => token.slice(54, 64))).size).toBe(
      200,
    );
    expect(new Set(made.map(({ tokenHash }) => tokenHash)).size).toBe(200);
  });

  test.prop([anyUuid])(
    "gives back the organization and the hash that were made",
    (organizationId) => {
      const { token, tokenHash } = createToken(organizationId);

      expect(readToken(token)).toEqual({ organizationId, tokenHash });
    },
  );

  it.each([
    ["an empty text", ""],
    ["text", "acme"],
    ["capital letters", "0190A000-0000-7000-8000-00000000000A"],
    ["no dashes", "0190a00000007000800000000000000a"],
    ["dashes in other places", "0190a0000000-7000-8000-0000-0000000a"],
    ["braces", "{0190a000-0000-7000-8000-00000000000a}"],
    ["a space before", " 0190a000-0000-7000-8000-00000000000a"],
    ["a line break after", "0190a000-0000-7000-8000-00000000000a\n"],
    ["a character too few", "0190a000-0000-7000-8000-00000000000"],
    ["a character too many", "0190a000-0000-7000-8000-00000000000a0"],
    ["a letter outside hex", "0190a000-0000-7000-8000-00000000000g"],
  ])("is not made for an organization with %s", (_label, organizationId) => {
    expect(() => createToken(organizationId)).toThrow(
      new Error("A share link needs the id of an organization"),
    );
  });
});

describe("reading a token", () => {
  it("gives the organization and the SHA-256 of the text of the secret", () => {
    expect(readToken(TOKEN)).toEqual({
      organizationId: ORG_A,
      tokenHash: SECRET_HASH,
    });
  });

  it("gives another hash when only the last character of the secret is different", () => {
    expect(readToken(WRONG_TOKEN)).toEqual({
      organizationId: ORG_A,
      tokenHash: OTHER_SECRET_HASH,
    });
  });

  it("gives the same hash under another organization", () => {
    expect(readToken(`${ORG_B_IN_TOKEN}${SECRET}`)).toEqual({
      organizationId: ORG_B,
      tokenHash: SECRET_HASH,
    });
  });

  it("knows the nil organization", () => {
    expect(readToken("A".repeat(65))).toEqual({
      organizationId: NIL,
      tokenHash:
        "0f007385b6f9d4b7eeb2748605afe1a984a0a3bfa3f014d09e2a784ce9e5cd1a",
    });
  });

  it.each(MALFORMED_TOKENS)("is null for %s", (_label, text) => {
    expect(readToken(text)).toBeNull();
  });

  it.each([..."BCDEFGHIJKLMNOP"])(
    "is null when the nil organization ends with %s and not with A",
    (last) => {
      expect(readToken(`${"A".repeat(21)}${last}${SECRET}`)).toBeNull();
    },
  );

  it("gives another organization when the last character adds a bit", () => {
    expect(readToken(`${"A".repeat(21)}Q${SECRET}`)).toEqual({
      organizationId: "00000000-0000-0000-0000-000000000001",
      tokenHash: SECRET_HASH,
    });
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a number", 65],
    ["an array with a good token", [TOKEN]],
    ["an array of 65 characters", [...TOKEN]],
    ["an object that turns into a good token", { toString: () => TOKEN }],
    ["a String object", new String(TOKEN)],
  ])("is null for %s", (_label, value) => {
    expect(readToken(value)).toBeNull();
  });

  test.prop([fc.anything()])("never throws", (value) => {
    expect(() => readToken(value)).not.toThrow();
  });

  test.prop([
    fc.nat({ max: 64 }),
    fc
      .string({ unit: "binary", minLength: 1, maxLength: 1 })
      .filter((character) => !BASE64URL.includes(character)),
  ])(
    "is null with one character outside of the alphabet",
    (index, character) => {
      expect(
        readToken(
          `${TOKEN.slice(0, index)}${character}${TOKEN.slice(index + 1)}`,
        ),
      ).toBeNull();
    },
  );

  test.prop([
    fc.nat({ max: 42 }),
    fc.constantFrom(...BASE64URL),
    fc.constantFrom(ORG_A_IN_TOKEN, ORG_B_IN_TOKEN),
  ])(
    "gives another hash for every other secret",
    (index, character, organization) => {
      fc.pre(SECRET[index] !== character);
      const secret = `${SECRET.slice(0, index)}${character}${SECRET.slice(index + 1)}`;
      const claim = readToken(`${organization}${secret}`);

      expect(claim?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(claim?.tokenHash).not.toBe(SECRET_HASH);
    },
  );
});
