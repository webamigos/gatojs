import { fc, test } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

import {
  invitationIdFromNext,
  magicLinkInvitationHintIdentifier,
} from "../magic-link-invitation-hint";

const INV_TWICE_B = "55555555-5555-4555-8555-555555555555";

describe("invitationIdFromNext", () => {
  it("reads the id of an invitation page", () => {
    expect(invitationIdFromNext(`/accept-invitation/${INV_TWICE_B}`)).toBe(
      INV_TWICE_B,
    );
  });

  it("lower-cases an upper-case id", () => {
    expect(
      invitationIdFromNext(
        "/accept-invitation/ABCDEFAB-ABCD-4ABC-8ABC-ABCDEFABCDEF",
      ),
    ).toBe("abcdefab-abcd-4abc-8abc-abcdefabcdef");
  });

  it("reads the bare id out of a link value", () => {
    expect(
      invitationIdFromNext(
        `/accept-invitation/${INV_TWICE_B}_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk`,
      ),
    ).toBe(INV_TWICE_B);
  });

  it.each([
    ["an empty proof", `${INV_TWICE_B}_`],
    ["a one-character proof", `${INV_TWICE_B}_x`],
    ["a dot before the proof", `${INV_TWICE_B}.${"a".repeat(43)}`],
    ["a 42-character proof", `${INV_TWICE_B}_${"a".repeat(42)}`],
    ["a 44-character proof", `${INV_TWICE_B}_${"a".repeat(44)}`],
    ["a query after the proof", `${INV_TWICE_B}_${"a".repeat(43)}?x=1`],
    ["a path after the proof", `${INV_TWICE_B}_${"a".repeat(43)}/x`],
  ])("ignores a value with %s", (_label, value) => {
    expect(invitationIdFromNext(`/accept-invitation/${value}`)).toBeNull();
  });

  it("ignores a longer path under the invitation page", () => {
    expect(invitationIdFromNext(`/accept-invitation/${INV_TWICE_B}/x`)).toBe(
      null,
    );
  });

  it("ignores an id that is not a uuid", () => {
    expect(invitationIdFromNext("/accept-invitation/not-an-id")).toBeNull();
  });

  it("ignores another page", () => {
    expect(invitationIdFromNext("/settings")).toBeNull();
  });

  it("ignores an id under another page whose path is as long as /accept-invitation/", () => {
    expect(
      invitationIdFromNext(`/refuse-invitation/${INV_TWICE_B}`),
    ).toBeNull();
  });

  it("ignores a query after the id", () => {
    expect(
      invitationIdFromNext(`/accept-invitation/${INV_TWICE_B}?x=1`),
    ).toBeNull();
  });

  it("ignores anything before /accept-invitation/", () => {
    expect(
      invitationIdFromNext(`/x/accept-invitation/${INV_TWICE_B}`),
    ).toBeNull();
  });

  test.prop([fc.uuid()])(
    "reads back every uuid of an invitation page in lower case",
    (id) => {
      expect(invitationIdFromNext(`/accept-invitation/${id}`)).toBe(
        id.toLowerCase(),
      );
    },
  );

  test.prop([
    fc.uuid(),
    fc
      .string({ minLength: 1 })
      .filter((tail) => !/^_[A-Za-z0-9_-]{43}$/.test(tail)),
  ])("never reads an id followed by anything but a proof", (id, tail) => {
    expect(invitationIdFromNext(`/accept-invitation/${id}${tail}`)).toBe(null);
  });
});

describe("magicLinkInvitationHintIdentifier", () => {
  it("is magic-link-invitation: and the base64url SHA-256 of the token", () => {
    expect(magicLinkInvitationHintIdentifier("fixture-token-gate")).toBe(
      "magic-link-invitation:GukG9NrpEnXAamz-Vp8SUIpu7T6o_1Eamw7LxxJY4yE",
    );
  });

  test.prop([fc.string({ minLength: 1 })])(
    "never carries the token itself",
    (token) => {
      expect(magicLinkInvitationHintIdentifier(token)).toMatch(
        /^magic-link-invitation:[A-Za-z0-9_-]{43}$/,
      );
    },
  );
});
