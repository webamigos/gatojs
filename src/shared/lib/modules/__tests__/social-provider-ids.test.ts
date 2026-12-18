import { socialProviderList } from "@better-auth/core/social-providers";
import { describe, expect, it } from "vitest";
import {
  SOCIAL_PROVIDER_IDS,
  TESTED_SOCIAL_PROVIDERS,
} from "../gato-config-auth";

describe("SOCIAL_PROVIDER_IDS", () => {
  it("lists exactly the providers of the installed better-auth", () => {
    expect([...SOCIAL_PROVIDER_IDS].sort()).toEqual(
      [...socialProviderList].sort(),
    );
  });

  it("lists the 36 ids of better-auth 1.7.30", () => {
    expect([...SOCIAL_PROVIDER_IDS].sort()).toEqual([
      "apple",
      "atlassian",
      "cloudflare",
      "cognito",
      "discord",
      "dropbox",
      "facebook",
      "figma",
      "github",
      "gitlab",
      "google",
      "huggingface",
      "kakao",
      "kick",
      "line",
      "linear",
      "linkedin",
      "microsoft",
      "naver",
      "notion",
      "paybin",
      "paypal",
      "polar",
      "railway",
      "reddit",
      "roblox",
      "salesforce",
      "slack",
      "spotify",
      "tiktok",
      "twitch",
      "twitter",
      "vercel",
      "vk",
      "wechat",
      "zoom",
    ]);
    expect(SOCIAL_PROVIDER_IDS).toHaveLength(36);
  });
});

describe("TESTED_SOCIAL_PROVIDERS", () => {
  it("has labels for google, github and microsoft only", () => {
    expect(TESTED_SOCIAL_PROVIDERS).toEqual({
      google: { label: "Google" },
      github: { label: "GitHub" },
      microsoft: { label: "Microsoft" },
    });
  });
});
