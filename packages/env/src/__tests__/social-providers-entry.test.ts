import { describe, expect, it } from "vitest";
import * as mainEntry from "@gatojs/env";
import * as lightEntry from "@gatojs/env/social-providers";

describe.each([
  ["@gatojs/env", mainEntry],
  ["@gatojs/env/social-providers", lightEntry],
])("the social providers of %s", (_name, entry) => {
  it("lists the provider ids", () => {
    expect(entry.SOCIAL_PROVIDER_IDS).toHaveLength(36);
    expect(entry.SOCIAL_PROVIDER_IDS).toEqual(
      expect.arrayContaining(["apple", "github", "google", "wechat"]),
    );
  });

  it("names the variables of a provider", () => {
    expect(entry.socialProviderEnvNames("google")).toEqual({
      clientId: "AUTH_GOOGLE_CLIENT_ID",
      clientSecret: "AUTH_GOOGLE_CLIENT_SECRET",
    });
    expect(entry.socialProviderEnvNames("my-login")).toEqual({
      clientId: "AUTH_MY_LOGIN_CLIENT_ID",
      clientSecret: "AUTH_MY_LOGIN_CLIENT_SECRET",
    });
  });
});

it("the main entry keeps the rules and the warnings of social providers", () => {
  expect(mainEntry.socialProviderEnvRules(["google"])).toHaveLength(2);
  expect(mainEntry.socialProviderEnvWarnings({}, [])).toEqual([]);
});
