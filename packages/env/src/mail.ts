import type { z } from "zod";
import type { CoreEnv } from "./core-env-schema";
import { allOrNone, type EnvRule } from "./rules";
import { targetEnvOrUndefined, type TargetEnv } from "./target-env";

export const MAIL_PROVIDERS = ["smtp", "console"] as const;

export type MailProvider = (typeof MAIL_PROVIDERS)[number];

export const MAIL_TRANSPORT_ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;

export type MailTransportDescriptor = {
  id: string;
  module: string;
  enabled: boolean;
  detectFrom?: string;
};

export type MailEnvOptions = {
  mailTransports?: readonly MailTransportDescriptor[];
};

export const MODULE_MAIL_TRANSPORT_HINTS: readonly {
  id: string;
  module: string;
  detectFrom?: string;
}[] = [
  { id: "resend", module: "mail-resend", detectFrom: "RESEND_API_KEY" },
  { id: "ses", module: "mail-ses" },
];

export type SmtpOptions = {
  host: string;
  port: number;
  secure: boolean;
  auth?: { user: string; pass: string };
};

export type MailConfig =
  | { provider: "smtp"; transport: string }
  | { provider: "smtp"; transport: SmtpOptions }
  | { provider: "transport"; id: string }
  | { provider: "console"; explicit: boolean };

export type MailEnv = Pick<
  CoreEnv,
  | "MAIL_PROVIDER"
  | "SMTP_URL"
  | "SMTP_HOST"
  | "SMTP_PORT"
  | "SMTP_USER"
  | "SMTP_PASS"
  | "SMTP_SECURE"
>;

const SMTP_URL_EXCLUDES = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_SECURE",
] as const;

function smtpConfig(env: MailEnv): MailConfig {
  if (env.SMTP_URL) {
    return { provider: "smtp", transport: env.SMTP_URL };
  }
  if (!env.SMTP_HOST) {
    throw new Error(
      'MAIL_PROVIDER is "smtp" but neither SMTP_HOST nor SMTP_URL is set',
    );
  }
  const options: SmtpOptions = {
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
  };
  if (env.SMTP_USER && env.SMTP_PASS) {
    options.auth = { user: env.SMTP_USER, pass: env.SMTP_PASS };
  }
  return { provider: "smtp", transport: options };
}

type Detection = { id: string; module: string; variable: string };

function transportsOf({ mailTransports = [] }: MailEnvOptions = {}): {
  descriptors: readonly MailTransportDescriptor[];
  enabled: readonly MailTransportDescriptor[];
} {
  return {
    descriptors: mailTransports,
    enabled: mailTransports.filter(({ enabled }) => enabled),
  };
}

function detectionsOf(
  env: Record<string, unknown>,
  transports: readonly { id: string; module: string; detectFrom?: string }[],
): Detection[] {
  return transports.flatMap(({ id, module, detectFrom }) =>
    detectFrom === undefined || !isSet(env[detectFrom])
      ? []
      : [{ id, module, variable: detectFrom }],
  );
}

function detectProvider(
  env: Partial<MailEnv> & Record<string, unknown>,
  options: MailEnvOptions | undefined,
): string | undefined {
  if (env.SMTP_URL || env.SMTP_HOST) {
    return "smtp";
  }
  return detectionsOf(env, transportsOf(options).enabled)[0]?.id;
}

export function selectedMailProvider(
  env: Partial<MailEnv> & Record<string, unknown>,
  options?: MailEnvOptions,
): string | undefined {
  return env.MAIL_PROVIDER ?? detectProvider(env, options);
}

export function resolveMailConfig(
  env: MailEnv & Record<string, unknown>,
  options?: MailEnvOptions,
): MailConfig {
  const provider = selectedMailProvider(env, options);
  if (provider === "smtp") {
    return smtpConfig(env);
  }
  if (provider === undefined || provider === "console") {
    return { provider: "console", explicit: provider === "console" };
  }
  return { provider: "transport", id: provider };
}

function isSet(value: unknown): boolean {
  return typeof value === "string" && value.trim() !== "";
}

function normalized(value: unknown): string | undefined {
  return isSet(value) ? String(value).trim().toLowerCase() : undefined;
}

const smtpNeedsHostOrUrl: EnvRule = (env, ctx) => {
  if (
    normalized(env.MAIL_PROVIDER) === "smtp" &&
    !isSet(env.SMTP_HOST) &&
    !isSet(env.SMTP_URL)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["SMTP_HOST"],
      message: 'SMTP_HOST or SMTP_URL is required when MAIL_PROVIDER is "smtp"',
    });
  }
};

const smtpUrlExcludesSplitSettings: EnvRule = (env, ctx) => {
  if (!isSet(env.SMTP_URL)) {
    return;
  }
  for (const name of SMTP_URL_EXCLUDES.filter((name) => isSet(env[name]))) {
    ctx.addIssue({
      code: "custom",
      path: [name],
      message: `SMTP_URL is set: drop ${name}, or drop SMTP_URL and use ${name}`,
    });
  }
};

const PROVIDER_VARIABLES = [
  "MAIL_PROVIDER",
  "SMTP_HOST",
  "SMTP_URL",
  "RESEND_API_KEY",
] as const;

type ProviderVariable = (typeof PROVIDER_VARIABLES)[number];

function providerConfigured(
  env: Partial<Record<ProviderVariable, unknown>> & Record<string, unknown>,
  enabled: readonly MailTransportDescriptor[] = [],
): boolean {
  return (
    PROVIDER_VARIABLES.some((name) => isSet(env[name])) ||
    detectionsOf(env, enabled).length > 0
  );
}

export function productionMailRule(options: MailEnvOptions = {}): EnvRule {
  const { enabled } = transportsOf(options);
  return (env, ctx) => {
    if (
      targetEnvOrUndefined(env) === "production" &&
      !providerConfigured(env, enabled)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["MAIL_PROVIDER"],
        message:
          "no mail provider configured for production: set SMTP_HOST, SMTP_URL or RESEND_API_KEY, or MAIL_PROVIDER=console to send no mail",
      });
    }
  };
}

const smtpRuleList: readonly EnvRule[] = [
  smtpNeedsHostOrUrl,
  smtpUrlExcludesSplitSettings,
  allOrNone(["SMTP_USER", "SMTP_PASS"], "SMTP authentication"),
];

const mailRuleList: readonly EnvRule[] = [
  productionMailRule(),
  ...smtpRuleList,
];

function runRules(rules: readonly EnvRule[]): EnvRule {
  return (env, ctx) => {
    for (const rule of rules) {
      rule(env, ctx);
    }
  };
}

export const mailRules: EnvRule = runRules(mailRuleList);

export const smtpMailRules: EnvRule = runRules(smtpRuleList);

const MAX_SUGGESTION_DISTANCE = 2;

function editDistance(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let row = 1; row <= from.length; row++) {
    const current = [row];
    for (let column = 1; column <= to.length; column++) {
      const substitution = from[row - 1] === to[column - 1] ? 0 : 1;
      current.push(
        Math.min(
          previous[column] + 1,
          current[column - 1] + 1,
          previous[column - 1] + substitution,
        ),
      );
    }
    previous = current;
  }
  return previous[to.length];
}

function suggestion(value: string, known: readonly string[]): string {
  let best = { id: known[0], distance: editDistance(value, known[0]) };
  for (const id of known) {
    const distance = editDistance(value, id);
    if (distance < best.distance) {
      best = { id, distance };
    }
  }
  return best.distance <= MAX_SUGGESTION_DISTANCE
    ? ` (did you mean "${best.id}"?)`
    : "";
}

function addIssue(ctx: z.RefinementCtx, name: string, message: string): void {
  ctx.addIssue({ code: "custom", path: [name], message });
}

function mailProviderIssue(ctx: z.RefinementCtx, message: string): void {
  addIssue(ctx, "MAIL_PROVIDER", message);
}

function reportDuplicates(
  enabled: readonly MailTransportDescriptor[],
  ctx: z.RefinementCtx,
): void {
  const firstModule = new Map<string, string>();
  for (const { id, module } of enabled) {
    const first = firstModule.get(id);
    if (first === undefined) {
      firstModule.set(id, module);
    } else {
      ctx.addIssue({
        code: "custom",
        path: ["MAIL_PROVIDER"],
        message: `mail transport id "${id}" is declared by modules "${first}" and "${module}"`,
        params: { missing: [] },
      });
    }
  }
}

function reportUnknownProvider(
  provider: string,
  descriptors: readonly MailTransportDescriptor[],
  enabled: readonly MailTransportDescriptor[],
  ctx: z.RefinementCtx,
): void {
  const known = [
    ...new Set([...MAIL_PROVIDERS, ...enabled.map(({ id }) => id)]),
  ];
  if (known.includes(provider)) {
    return;
  }
  const disabled = descriptors.find(({ id }) => id === provider);
  if (disabled !== undefined) {
    mailProviderIssue(
      ctx,
      `mail transport "${provider}" comes from module "${disabled.module}", which is disabled`,
    );
    return;
  }
  const hint = MODULE_MAIL_TRANSPORT_HINTS.find(({ id }) => id === provider);
  if (hint !== undefined) {
    mailProviderIssue(
      ctx,
      `mail transport "${provider}" is provided by module "${hint.module}"; run npm run gato -- add ${hint.module}`,
    );
    return;
  }
  mailProviderIssue(
    ctx,
    `unknown mail provider; known: ${known.join(", ")}${suggestion(provider, known)}`,
  );
}

function reportDetection(
  env: Record<string, unknown>,
  descriptors: readonly MailTransportDescriptor[],
  enabled: readonly MailTransportDescriptor[],
  ctx: z.RefinementCtx,
): void {
  if (isSet(env.SMTP_URL) || isSet(env.SMTP_HOST)) {
    return;
  }
  const detected = detectionsOf(env, enabled);
  if (detected.length > 1) {
    const [first, second] = detected;
    mailProviderIssue(
      ctx,
      `set MAIL_PROVIDER: ${first.variable} (${first.id}) and ${second.variable} (${second.id}) both select a mail transport`,
    );
    return;
  }
  if (detected.length === 1) {
    return;
  }
  for (const { module, variable } of detectionsOf(env, descriptors)) {
    addIssue(
      ctx,
      variable,
      `${variable} is read by module "${module}", which is disabled`,
    );
  }
  const notInstalled = MODULE_MAIL_TRANSPORT_HINTS.filter(
    (hint) => !descriptors.some(({ id }) => id === hint.id),
  );
  for (const { module, variable } of detectionsOf(env, notInstalled)) {
    addIssue(
      ctx,
      variable,
      `${variable} is read by module "${module}", which is not installed; run npm run gato -- add ${module}`,
    );
  }
}

export function mailTransportRules(options: MailEnvOptions): EnvRule {
  const { descriptors, enabled } = transportsOf(options);
  return (env, ctx) => {
    reportDuplicates(enabled, ctx);
    const provider = normalized(env.MAIL_PROVIDER);
    if (provider === undefined) {
      reportDetection(env, descriptors, enabled, ctx);
      return;
    }
    if (MAIL_TRANSPORT_ID_PATTERN.test(provider)) {
      reportUnknownProvider(provider, descriptors, enabled, ctx);
    }
  };
}

export type WarningEnv = { TARGET_ENV: TargetEnv } & Partial<
  Record<ProviderVariable, string | undefined>
>;

// WHY: takes the mail options like checkEnv so callers pass the same value everywhere;
// an explicit MAIL_PROVIDER already counts as configured, so the options change nothing yet.
export const envWarnings: (
  env: WarningEnv,
  options?: MailEnvOptions,
) => string[] = (env) => {
  if (env.TARGET_ENV === "staging" && !providerConfigured(env)) {
    return ["no mail provider configured for staging: mail is only logged"];
  }
  return [];
};
