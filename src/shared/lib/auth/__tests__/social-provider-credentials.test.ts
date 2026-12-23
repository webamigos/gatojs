import { describe, expect, it } from "vitest";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";
import { configuredSocialProviders } from "../social-provider-credentials";

function settingsWith(
  socialProviders: AuthSettings["socialProviders"],
): AuthSettings {
  return {
    passwordMinLength: 8,
    passwordEnabled: true,
    sessionExpiresInSeconds: 604800,
    sessionUpdateAgeSeconds: 86400,
    organizationMemberLimit: 10000,
    emailVerification: "off",
    socialProviders,
    socialSignInForSuperadmin: false,
    magicLink: null,
    twoFactorEnabled: false,
  };
}

const GOOGLE_PAIR = {
  AUTH_GOOGLE_CLIENT_ID: "google-id",
  AUTH_GOOGLE_CLIENT_SECRET: "google-secret",
};

const GITHUB_PAIR = {
  AUTH_GITHUB_CLIENT_ID: "github-id",
  AUTH_GITHUB_CLIENT_SECRET: "github-secret",
};

describe("configuredSocialProviders", () => {
  it("google and github listed, only the github pair set → one github entry", () => {
    expect(
      configuredSocialProviders(
        settingsWith([{ id: "google" }, { id: "github" }]),
        GITHUB_PAIR,
      ),
    ).toEqual([
      {
        provider: { id: "github" },
        clientId: "github-id",
        clientSecret: "github-secret",
      },
    ]);
  });

  it("both pairs set → google first, as listed", () => {
    expect(
      configuredSocialProviders(
        settingsWith([{ id: "google" }, { id: "github" }]),
        { ...GITHUB_PAIR, ...GOOGLE_PAIR },
      ).map((entry) => entry.clientId),
    ).toEqual(["google-id", "github-id"]);
  });

  it("config order github, google → github first whatever the env order", () => {
    expect(
      configuredSocialProviders(
        settingsWith([{ id: "github" }, { id: "google" }]),
        { ...GOOGLE_PAIR, ...GITHUB_PAIR },
      ).map((entry) => entry.provider.id),
    ).toEqual(["github", "google"]);
  });

  it("three providers listed as microsoft, google, github → that order", () => {
    expect(
      configuredSocialProviders(
        settingsWith([{ id: "microsoft" }, { id: "google" }, { id: "github" }]),
        {
          ...GITHUB_PAIR,
          ...GOOGLE_PAIR,
          AUTH_MICROSOFT_CLIENT_ID: "ms-id",
          AUTH_MICROSOFT_CLIENT_SECRET: "ms-secret",
        },
      ).map((entry) => entry.provider.id),
    ).toEqual(["microsoft", "google", "github"]);
  });

  it("an entry keeps the provider options from the config", () => {
    expect(
      configuredSocialProviders(
        settingsWith([
          { id: "google", hostedDomain: "example.com", label: "Work Google" },
        ]),
        GOOGLE_PAIR,
      ),
    ).toEqual([
      {
        provider: {
          id: "google",
          hostedDomain: "example.com",
          label: "Work Google",
        },
        clientId: "google-id",
        clientSecret: "google-secret",
      },
    ]);
  });

  it("only the id set → provider left out", () => {
    expect(
      configuredSocialProviders(settingsWith([{ id: "google" }]), {
        AUTH_GOOGLE_CLIENT_ID: "google-id",
      }),
    ).toEqual([]);
  });

  it("only the secret set → provider left out", () => {
    expect(
      configuredSocialProviders(settingsWith([{ id: "google" }]), {
        AUTH_GOOGLE_CLIENT_SECRET: "google-secret",
      }),
    ).toEqual([]);
  });

  it("blank values count as unset → provider left out", () => {
    expect(
      configuredSocialProviders(settingsWith([{ id: "google" }]), {
        AUTH_GOOGLE_CLIENT_ID: "  ",
        AUTH_GOOGLE_CLIENT_SECRET: "google-secret",
      }),
    ).toEqual([]);
    expect(
      configuredSocialProviders(settingsWith([{ id: "google" }]), {
        AUTH_GOOGLE_CLIENT_ID: "google-id",
        AUTH_GOOGLE_CLIENT_SECRET: "\t",
      }),
    ).toEqual([]);
  });

  it("a pair for a provider that is not listed → ignored", () => {
    expect(
      configuredSocialProviders(settingsWith([{ id: "google" }]), {
        ...GITHUB_PAIR,
      }),
    ).toEqual([]);
  });

  it("no providers listed → empty", () => {
    expect(
      configuredSocialProviders(settingsWith([]), {
        ...GOOGLE_PAIR,
        ...GITHUB_PAIR,
      }),
    ).toEqual([]);
  });

  it("undefined env values → provider left out", () => {
    expect(
      configuredSocialProviders(settingsWith([{ id: "google" }]), {
        AUTH_GOOGLE_CLIENT_ID: undefined,
        AUTH_GOOGLE_CLIENT_SECRET: undefined,
      }),
    ).toEqual([]);
  });
});
