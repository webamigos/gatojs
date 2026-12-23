import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: { BETTER_AUTH_SECRET: "s".repeat(48) },
}));

vi.mock("@/env", () => ({ env: mockEnv }));

import {
  createInvitationLinkValue,
  isInvitationProofValid,
  readInvitationLinkValue,
} from "../invitation-link";

const ID = "11111111-1111-4111-8111-111111111111";
const EMAIL = "anna@example.com";
const PROOF = "kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";
const LINK_VALUE =
  "11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ID_PROOF = "GKiEumprPWBpg1HoeBRVhCpZcdJ-CVu62vqejwrteO8";
const EVE_PROOF = "Z6QFFKf0SEQ2IiXmDmpXcIF9aVEyJuCbFtBhwZJXkno";
const OTHER_SECRET_PROOF = "c3lRc66Bn9BGm7ClWEkA4zB517t08CLC3OqWuqlJN8Y";
const HEX_LINK_VALUE =
  "abcdef01-2345-4678-9abc-def012345678_V-8c26xn9lV7F6qyfqG3IVFsu3lVieqLPXBhue1lN0o";

beforeEach(() => {
  mockEnv.BETTER_AUTH_SECRET = "s".repeat(48);
});

describe("createInvitationLinkValue", () => {
  it("joins the id and a 43-character base64url proof with an underscore", () => {
    const value = createInvitationLinkValue({ id: ID, email: EMAIL });

    expect(value).toBe(LINK_VALUE);
    expect(value).toMatch(
      /^11111111-1111-4111-8111-111111111111_[A-Za-z0-9_-]{43}$/,
    );
  });

  it("gives the same value for the same input", () => {
    expect(createInvitationLinkValue({ id: ID, email: EMAIL })).toBe(
      LINK_VALUE,
    );
    expect(createInvitationLinkValue({ id: ID, email: EMAIL })).toBe(
      LINK_VALUE,
    );
  });

  it.each(["ANNA@Example.com ", " anna@example.com", "Anna@EXAMPLE.COM\n"])(
    "ignores letter case and outer spaces of the address %j",
    (email) => {
      expect(createInvitationLinkValue({ id: ID, email })).toBe(LINK_VALUE);
    },
  );

  it("lower-cases an upper-case id", () => {
    expect(
      createInvitationLinkValue({
        id: "ABCDEF01-2345-4678-9ABC-DEF012345678",
        email: EMAIL,
      }),
    ).toBe(HEX_LINK_VALUE);
  });

  it.each([
    ["another id", { id: OTHER_ID, email: EMAIL }, OTHER_ID_PROOF],
    ["another address", { id: ID, email: "eve@example.com" }, EVE_PROOF],
  ])("gives another proof for %s", (_label, input, proof) => {
    expect(createInvitationLinkValue(input).slice(37)).toBe(proof);
  });

  it("gives another proof with another secret", () => {
    mockEnv.BETTER_AUTH_SECRET = "t".repeat(48);

    expect(createInvitationLinkValue({ id: ID, email: EMAIL }).slice(37)).toBe(
      OTHER_SECRET_PROOF,
    );
  });

  test.prop([fc.uuid(), fc.emailAddress()])(
    "every value is read back to its id and a proof valid for the address",
    (id, email) => {
      const read = readInvitationLinkValue(
        createInvitationLinkValue({ id, email }),
      );

      expect(read?.id).toBe(id);
      expect(
        isInvitationProofValid({ id, email, proof: read?.proof ?? null }),
      ).toBe(true);
    },
  );
});

describe("isInvitationProofValid", () => {
  it("accepts the proof of the id and the address", () => {
    expect(isInvitationProofValid({ id: ID, email: EMAIL, proof: PROOF })).toBe(
      true,
    );
  });

  it("accepts the address in another letter case with outer spaces and an upper-case id", () => {
    expect(
      isInvitationProofValid({
        id: "ABCDEF01-2345-4678-9ABC-DEF012345678",
        email: " ANNA@Example.com ",
        proof: "V-8c26xn9lV7F6qyfqG3IVFsu3lVieqLPXBhue1lN0o",
      }),
    ).toBe(true);
  });

  it.each([
    ["another id", { id: OTHER_ID, email: EMAIL, proof: PROOF }],
    ["another address", { id: ID, email: "eve@example.com", proof: PROOF }],
    [
      "the proof of another id",
      { id: ID, email: EMAIL, proof: OTHER_ID_PROOF },
    ],
    [
      "the proof of another address",
      { id: ID, email: EMAIL, proof: EVE_PROOF },
    ],
    [
      "the proof made with another secret",
      { id: ID, email: EMAIL, proof: OTHER_SECRET_PROOF },
    ],
  ])("refuses %s", (_label, input) => {
    expect(isInvitationProofValid(input)).toBe(false);
  });

  it("refuses the proof after the secret changed", () => {
    mockEnv.BETTER_AUTH_SECRET = "t".repeat(48);

    expect(isInvitationProofValid({ id: ID, email: EMAIL, proof: PROOF })).toBe(
      false,
    );
  });

  it.each([
    ["first character changed", `l${PROOF.slice(1)}`],
    ["last character changed", `${PROOF.slice(0, 42)}w`],
    ["last character changed only in unused bits", `${PROOF.slice(0, 42)}l`],
    ["letter case changed", PROOF.toLowerCase()],
    ["one character less", PROOF.slice(0, 42)],
    ["one character more", `${PROOF}k`],
    ["base64 padding", `${PROOF}=`],
    ["base64 alphabet", PROOF.replace("_", "/")],
    ["an outer space", ` ${PROOF}`],
    ["an empty proof", ""],
    ["one character", "k"],
    ["43 characters of more than one byte", "ż".repeat(43)],
    ["a very long proof", "k".repeat(100_000)],
    ["null", null],
  ])("refuses a proof with %s", (_label, proof) => {
    expect(isInvitationProofValid({ id: ID, email: EMAIL, proof })).toBe(false);
  });

  test.prop([fc.string()])(
    "never throws and refuses any other text",
    (proof) => {
      fc.pre(proof !== PROOF);

      expect(isInvitationProofValid({ id: ID, email: EMAIL, proof })).toBe(
        false,
      );
    },
  );
});

describe("readInvitationLinkValue", () => {
  it("reads a link value into its id and proof", () => {
    expect(readInvitationLinkValue(LINK_VALUE)).toEqual({
      id: ID,
      proof: PROOF,
    });
  });

  it("reads a bare id with no proof", () => {
    expect(readInvitationLinkValue(ID)).toEqual({ id: ID, proof: null });
  });

  it("lower-cases the id and keeps the letter case of the proof", () => {
    expect(
      readInvitationLinkValue("ABCDEF01-2345-4678-9ABC-DEF012345678"),
    ).toEqual({ id: "abcdef01-2345-4678-9abc-def012345678", proof: null });
    expect(
      readInvitationLinkValue(`ABCDEF01-2345-4678-9ABC-DEF012345678_${PROOF}`),
    ).toEqual({ id: "abcdef01-2345-4678-9abc-def012345678", proof: PROOF });
  });

  it("reads a proof made of underscores and dashes", () => {
    expect(readInvitationLinkValue(`${ID}_${"_".repeat(43)}`)).toEqual({
      id: ID,
      proof: "___________________________________________",
    });
  });

  it.each([
    ["an empty proof", `${ID}_`],
    ["a one-character proof", `${ID}_x`],
    ["a 42-character proof", `${ID}_${PROOF.slice(0, 42)}`],
    ["a 44-character proof", `${ID}_${PROOF}k`],
    ["a dot before the proof", `${ID}.${PROOF}`],
    ["a dash before the proof", `${ID}-${PROOF}`],
    ["a character outside base64url", `${ID}_${PROOF.slice(0, 42)}=`],
    ["text before", `x${LINK_VALUE}`],
    ["text after", `${LINK_VALUE}/x`],
    ["a space before", ` ${LINK_VALUE}`],
    ["a line break after", `${LINK_VALUE}\n`],
    ["a space after a bare id", `${ID} `],
    ["a line break after a bare id", `${ID}\n`],
    ["an id that is not a uuid", `inv-1_${PROOF}`],
    ["36 characters that are not a uuid", `${"x".repeat(36)}_${PROOF}`],
    ["only a proof", PROOF],
    ["an empty text", ""],
    ["a number", 42],
    ["null", null],
    ["undefined", undefined],
    ["an array", [LINK_VALUE]],
    ["an object", { id: ID, proof: PROOF }],
  ])("reads %s as null", (_label, value) => {
    expect(readInvitationLinkValue(value)).toBeNull();
  });

  test.prop([fc.anything()])(
    "never throws and reads anything else as null",
    (value) => {
      expect(readInvitationLinkValue(value)).toBeNull();
    },
  );
});
