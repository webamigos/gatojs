import {
  TARGET_ENVS,
  targetEnvOrUndefined,
  type TargetEnv,
} from "./target-env";
import { allOrNone, type EnvRule } from "./rules";

export const SOCIAL_PROVIDER_IDS = [
  "apple",
  "atlassian",
  "cloudflare",
  "cognito",
  "discord",
  "facebook",
  "figma",
  "github",
  "microsoft",
  "google",
  "huggingface",
  "slack",
  "spotify",
  "twitch",
  "twitter",
  "dropbox",
  "kick",
  "linear",
  "linkedin",
  "gitlab",
  "tiktok",
  "reddit",
  "roblox",
  "salesforce",
  "vk",
  "zoom",
  "notion",
  "kakao",
  "naver",
  "line",
  "paybin",
  "paypal",
  "polar",
  "railway",
  "vercel",
  "wechat",
] as const;

export function socialProviderEnvNames(id: string): {
  clientId: string;
  clientSecret: string;
} {
  const prefix = `AUTH_${id.toUpperCase().replaceAll("-", "_")}`;
  return {
    clientId: `${prefix}_CLIENT_ID`,
    clientSecret: `${prefix}_CLIENT_SECRET`,
  };
}

const TARGET_ENVS_REQUIRING_PROVIDER_KEYS = ["staging", "production"];

function isSet(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function requiresKeys(env: Record<string, unknown>): boolean {
  const targetEnv = targetEnvOrUndefined(env);
  return (
    targetEnv !== undefined &&
    TARGET_ENVS_REQUIRING_PROVIDER_KEYS.includes(targetEnv)
  );
}

function isKeyOptionalTargetEnv(value: unknown): boolean {
  return (
    typeof value === "string" &&
    TARGET_ENVS.includes(value as TargetEnv) &&
    !TARGET_ENVS_REQUIRING_PROVIDER_KEYS.includes(value)
  );
}

function bothUnset(env: Record<string, unknown>, id: string): boolean {
  const { clientId, clientSecret } = socialProviderEnvNames(id);
  return !isSet(env[clientId]) && !isSet(env[clientSecret]);
}

function listedProviderRule(id: string): EnvRule {
  const { clientId, clientSecret } = socialProviderEnvNames(id);
  return (env, ctx) => {
    if (!requiresKeys(env) || !bothUnset(env, id)) {
      return;
    }
    ctx.addIssue({
      code: "custom",
      path: [clientId],
      message: `${clientId} and ${clientSecret} are required when auth.socialProviders lists ${id} (TARGET_ENV=${String(targetEnvOrUndefined(env))})`,
    });
  };
}

export function socialProviderEnvRules(ids: readonly string[]): EnvRule[] {
  return ids.flatMap((id) => {
    const { clientId, clientSecret } = socialProviderEnvNames(id);
    return [
      allOrNone([clientId, clientSecret], `social provider ${id}`),
      listedProviderRule(id),
    ];
  });
}

export function socialProviderEnvWarnings(
  env: Record<string, unknown>,
  ids: readonly string[],
): string[] {
  if (ids.length === 0) {
    return [];
  }
  const hiddenButtons = !isKeyOptionalTargetEnv(env.TARGET_ENV)
    ? []
    : ids
        .filter((id) => bothUnset(env, id))
        .map((id) => {
          const { clientId, clientSecret } = socialProviderEnvNames(id);
          return `auth.socialProviders lists ${id} but ${clientId} and ${clientSecret} are not set: its button is hidden`;
        });
  const unlisted = SOCIAL_PROVIDER_IDS.filter(
    (id) =>
      !ids.includes(id) && isSet(env[socialProviderEnvNames(id).clientId]),
  ).map(
    (id) =>
      `${socialProviderEnvNames(id).clientId} is set but auth.socialProviders does not list ${id}`,
  );
  return [...hiddenButtons, ...unlisted];
}
