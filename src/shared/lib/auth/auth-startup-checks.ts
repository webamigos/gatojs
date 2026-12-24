import {
  authEnvSchema,
  checkEnv,
  resolveMailConfig,
  selectedMailProvider,
  type AuthEnv,
  type EnvCheckOptions,
  type EnvSource,
  type StartupIo,
  type TargetEnv,
} from "@gatojs/env";
import type { z } from "zod";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";

export interface AuthStartupInput {
  settings: AuthSettings;
  targetEnv: TargetEnv;
  mailProvider: ReturnType<typeof resolveMailConfig>["provider"] | null;
  publicSignup: boolean;
  multiOrg: boolean;
  requiredSignupField: boolean;
  authPluginIds?: readonly string[];
}

export interface AuthStartupFindings {
  errors: string[];
  warnings: string[];
}

const MAIL_NEVER_ARRIVES =
  'auth.emailVerification is "required" but MAIL_PROVIDER is console: verification mail would never arrive';
const OPEN_SIGNUP_GAP =
  'AUTH_PUBLIC_SIGNUP=true with MULTI_ORG=true and auth.emailVerification "off": anyone can sign up with another person\'s address; set auth.emailVerification to "required"';
const LINKS_NEVER_ARRIVE =
  "auth.magicLink is on but MAIL_PROVIDER is console: sign-in links would never arrive";
const NOBODY_COULD_SIGN_IN =
  "auth.password.enabled is false but MAIL_PROVIDER is console: nobody could sign in";
const NOBODY_CAN_REGISTER =
  "auth.password.enabled is false but a module declares a required sign-up field: new users cannot register themselves and organization invitations do not work for people without an account, only a global admin can add them";
const TWO_FACTOR_PLUGIN_ID = "two-factor";
const TWO_FACTOR_PLUGIN_TWICE =
  'auth.twoFactor is on, but authPlugins already contains a "two-factor" plugin. Remove that plugin or turn the setting off.';

export function authStartupFindings(
  input: AuthStartupInput,
): AuthStartupFindings {
  const findings: AuthStartupFindings = { errors: [], warnings: [] };
  if (
    input.settings.twoFactorEnabled &&
    input.authPluginIds?.includes(TWO_FACTOR_PLUGIN_ID)
  ) {
    findings.errors.push(TWO_FACTOR_PLUGIN_TWICE);
  }
  const production = input.targetEnv === "production";
  if (!production && input.targetEnv !== "staging") {
    return findings;
  }
  const blocking = production ? findings.errors : findings.warnings;
  const required = input.settings.emailVerification === "required";
  if (required && input.mailProvider === "console") {
    blocking.push(MAIL_NEVER_ARRIVES);
  }
  if (!input.settings.passwordEnabled && input.mailProvider === "console") {
    blocking.push(NOBODY_COULD_SIGN_IN);
  }
  if (!required && input.publicSignup && input.multiOrg) {
    findings.warnings.push(OPEN_SIGNUP_GAP);
  }
  if (input.settings.magicLink !== null && input.mailProvider === "console") {
    findings.warnings.push(LINKS_NEVER_ARRIVE);
  }
  if (!input.settings.passwordEnabled && input.requiredSignupField) {
    findings.warnings.push(NOBODY_CAN_REGISTER);
  }
  return findings;
}

const NEXT_PRODUCTION_BUILD_PHASE = "phase-production-build";

export interface AuthStartupCheckInput {
  source: EnvSource;
  io: StartupIo;
  moduleSchemas: readonly z.ZodType[];
  options: EnvCheckOptions;
  settings: AuthSettings;
  requiredSignupField: boolean;
  authPluginIds?: readonly string[];
}

function reportAuthFindings(
  input: AuthStartupCheckInput,
  env: Pick<AuthEnv, "TARGET_ENV" | "AUTH_PUBLIC_SIGNUP" | "MULTI_ORG">,
  mailProvider: AuthStartupInput["mailProvider"],
): void {
  const { errors, warnings } = authStartupFindings({
    settings: input.settings,
    targetEnv: env.TARGET_ENV,
    mailProvider,
    publicSignup: env.AUTH_PUBLIC_SIGNUP,
    multiOrg: env.MULTI_ORG,
    requiredSignupField: input.requiredSignupField,
    authPluginIds: input.authPluginIds,
  });
  for (const warning of warnings) {
    input.io.warn(warning);
  }
  if (errors.length > 0) {
    for (const error of errors) {
      input.io.error(error);
    }
    input.io.exit(1);
  }
}

export function verifyAuthOnStartup(input: AuthStartupCheckInput): void {
  if (input.source.NEXT_PHASE === NEXT_PRODUCTION_BUILD_PHASE) {
    return;
  }
  const checked = checkEnv(input.source, input.moduleSchemas, input.options);
  if (!checked.ok) {
    return;
  }
  reportAuthFindings(
    input,
    checked.env,
    resolveMailConfig(checked.env, input.options).provider,
  );
}

export function verifyAuthAtBuild(input: AuthStartupCheckInput): void {
  const parsed = authEnvSchema.safeParse(input.source);
  if (!parsed.success) {
    return;
  }
  reportAuthFindings(
    input,
    parsed.data,
    selectedMailProvider(parsed.data) === "console" ? "console" : null,
  );
}
