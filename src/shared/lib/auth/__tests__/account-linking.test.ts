import { describe, expect, it } from "vitest";
import { ACCOUNT_OPTIONS } from "../account-linking";

describe("ACCOUNT_OPTIONS", () => {
  it("pins token encryption and the linking policy of the spec", () => {
    expect(ACCOUNT_OPTIONS).toEqual({
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        trustedProviders: [],
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
        updateUserInfoOnLink: false,
        allowUnlinkingAll: false,
      },
    });
  });

  it("trusts no provider", () => {
    expect(ACCOUNT_OPTIONS.accountLinking.trustedProviders).toHaveLength(0);
  });
});
