import { describe, expect, it } from "vitest";
import { isMagicLinkEligible } from "../magic-link-eligibility";

const NOW = new Date("2026-12-20T10:00:00.000Z");

const NO_INVITATION_PUBLIC_OFF = {
  hasPendingInvitation: false,
  publicSignup: false,
  requiredSignupField: false,
  now: NOW,
};

describe("isMagicLinkEligible for an existing user", () => {
  it("a user who was never banned can sign in", () => {
    expect(
      isMagicLinkEligible({
        ...NO_INVITATION_PUBLIC_OFF,
        user: { banned: null, banExpires: null },
      }),
    ).toBe(true);
  });

  it("a user with banned false can sign in", () => {
    expect(
      isMagicLinkEligible({
        ...NO_INVITATION_PUBLIC_OFF,
        user: { banned: false, banExpires: null },
      }),
    ).toBe(true);
  });

  it("a banned user without an end date cannot", () => {
    expect(
      isMagicLinkEligible({
        ...NO_INVITATION_PUBLIC_OFF,
        user: { banned: true, banExpires: null },
      }),
    ).toBe(false);
  });

  it("a ban that ended on 2026-12-19 counts as lifted", () => {
    expect(
      isMagicLinkEligible({
        ...NO_INVITATION_PUBLIC_OFF,
        user: {
          banned: true,
          banExpires: new Date("2026-12-19T00:00:00.000Z"),
        },
      }),
    ).toBe(true);
  });

  it("a ban that ends on 2026-12-21 still holds", () => {
    expect(
      isMagicLinkEligible({
        ...NO_INVITATION_PUBLIC_OFF,
        user: {
          banned: true,
          banExpires: new Date("2026-12-21T00:00:00.000Z"),
        },
      }),
    ).toBe(false);
  });

  it("a ban that ends one millisecond from now still holds", () => {
    expect(
      isMagicLinkEligible({
        ...NO_INVITATION_PUBLIC_OFF,
        user: {
          banned: true,
          banExpires: new Date("2026-12-20T10:00:00.001Z"),
        },
      }),
    ).toBe(false);
  });

  it("a banned user stays out even with an invitation and public sign-up on", () => {
    expect(
      isMagicLinkEligible({
        user: { banned: true, banExpires: null },
        hasPendingInvitation: true,
        publicSignup: true,
        requiredSignupField: false,
        now: NOW,
      }),
    ).toBe(false);
  });

  it("a required sign-up field does not stop an existing user", () => {
    expect(
      isMagicLinkEligible({
        user: { banned: null, banExpires: null },
        hasPendingInvitation: false,
        publicSignup: false,
        requiredSignupField: true,
        now: NOW,
      }),
    ).toBe(true);
  });
});

describe("isMagicLinkEligible for an address without a user", () => {
  it("invite-only without an invitation cannot", () => {
    expect(
      isMagicLinkEligible({ ...NO_INVITATION_PUBLIC_OFF, user: null }),
    ).toBe(false);
  });

  it("invite-only with a pending invitation can", () => {
    expect(
      isMagicLinkEligible({
        user: null,
        hasPendingInvitation: true,
        publicSignup: false,
        requiredSignupField: false,
        now: NOW,
      }),
    ).toBe(true);
  });

  it("public sign-up on without an invitation can", () => {
    expect(
      isMagicLinkEligible({
        user: null,
        hasPendingInvitation: false,
        publicSignup: true,
        requiredSignupField: false,
        now: NOW,
      }),
    ).toBe(true);
  });

  it("an invitation with a required sign-up field cannot, since the link collects no fields", () => {
    expect(
      isMagicLinkEligible({
        user: null,
        hasPendingInvitation: true,
        publicSignup: false,
        requiredSignupField: true,
        now: NOW,
      }),
    ).toBe(false);
  });

  it("public sign-up with a required sign-up field cannot", () => {
    expect(
      isMagicLinkEligible({
        user: null,
        hasPendingInvitation: false,
        publicSignup: true,
        requiredSignupField: true,
        now: NOW,
      }),
    ).toBe(false);
  });
});
