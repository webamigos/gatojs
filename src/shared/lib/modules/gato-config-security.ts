import { isHttpsUrlOrRootPath } from "./config-urls";
import type { GatoConfig } from "./gato-config";

export const CSP_MODES = ["enforce", "report-only", "off"] as const;

export type CspMode = (typeof CSP_MODES)[number];

export const CSP_DIRECTIVES = [
  "default-src",
  "script-src",
  "style-src",
  "img-src",
  "font-src",
  "connect-src",
  "media-src",
  "frame-src",
  "worker-src",
  "manifest-src",
  "object-src",
  "base-uri",
  "form-action",
  "frame-ancestors",
] as const;

export type CspDirective = (typeof CSP_DIRECTIVES)[number];

export interface GatoCsp {
  mode?: CspMode;
  directives?: Partial<Record<CspDirective, readonly string[]>>;
  reportUri?: string;
}

export interface GatoOutbound {
  allowedHosts?: readonly string[];
  allowPrivateNetworks?: boolean;
}

export const REQUEST_TENANT_GUARD_MODES = ["warn", "error"] as const;

export type RequestTenantGuardMode =
  (typeof REQUEST_TENANT_GUARD_MODES)[number];

export interface GatoSecurity {
  headers?: Record<string, string>;
  csp?: GatoCsp;
  outbound?: GatoOutbound;
  requestTenantGuard?: RequestTenantGuardMode;
}

const HEADER_NAME_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const CSP_HEADER_NAMES: readonly string[] = [
  "content-security-policy",
  "content-security-policy-report-only",
];
const FORBIDDEN_HEADER_NAMES: readonly string[] = ["set-cookie"];
const NEXT_MIDDLEWARE_HEADER_PREFIX = "x-middleware-";
const VISIBLE_ASCII_OR_WHITESPACE = /^[\t\x20-\x7e]*$/;
const VISIBLE_ASCII = /^[\x21-\x7e]+$/;
const POLICY_SEPARATOR = /[;,]/;
const SOURCE_SEPARATOR = /[;,\s]/;
const UNSAFE_SCRIPT_SOURCES: readonly string[] = [
  "'unsafe-inline'",
  "'unsafe-eval'",
];
const HOST_NAME_OR_WILDCARD = /^(\*\.)?([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/;

function headerProblem(
  name: string,
  value: string,
  firstWritten: Map<string, string>,
): string | undefined {
  const path = `security.headers.${name}`;
  if (!HEADER_NAME_TOKEN.test(name)) {
    return `${path}: not a valid header name`;
  }
  const normalized = name.toLowerCase();
  if (CSP_HEADER_NAMES.includes(normalized)) {
    return `${path}: set the policy in security.csp`;
  }
  if (
    FORBIDDEN_HEADER_NAMES.includes(normalized) ||
    normalized.startsWith(NEXT_MIDDLEWARE_HEADER_PREFIX)
  ) {
    return `${path}: not allowed`;
  }
  if (value.trim() === "") {
    return `${path}: must not be blank`;
  }
  if (/[\r\n]/.test(value)) {
    return `${path}: must not contain line breaks`;
  }
  if (!VISIBLE_ASCII_OR_WHITESPACE.test(value)) {
    return `${path}: must contain only visible ASCII characters, spaces or tabs`;
  }
  const first = firstWritten.get(normalized);
  if (first !== undefined) {
    return `${path}: duplicates ${first}`;
  }
  firstWritten.set(normalized, name);
  return undefined;
}

function headersProblems(headers: Record<string, string>): string[] {
  const firstWritten = new Map<string, string>();
  return Object.entries(headers).flatMap(([name, value]) => {
    const problem = headerProblem(name, value, firstWritten);
    return problem === undefined ? [] : [problem];
  });
}

function modeProblems(mode: string | undefined): string[] {
  if (mode === undefined || (CSP_MODES as readonly string[]).includes(mode)) {
    return [];
  }
  return [
    `security.csp.mode: must be "enforce", "report-only" or "off": ${mode}`,
  ];
}

function sourceProblem(
  directive: string,
  source: string,
  index: number,
): string | undefined {
  const path = `security.csp.directives.${directive}[${index}]`;
  if (SOURCE_SEPARATOR.test(source)) {
    return `${path}: must be one source without ';', ',' or spaces: ${source}`;
  }
  if (
    directive === "script-src" &&
    UNSAFE_SCRIPT_SOURCES.includes(source.toLowerCase())
  ) {
    return `${path}: ${source} is not allowed in script-src`;
  }
  return undefined;
}

function directivesProblems(
  directives: Record<string, readonly string[] | undefined>,
): string[] {
  return Object.entries(directives).flatMap(([directive, sources]) => {
    if (!(CSP_DIRECTIVES as readonly string[]).includes(directive)) {
      return [`security.csp.directives.${directive}: unknown directive`];
    }
    return (sources ?? []).flatMap((source, index) => {
      const problem = sourceProblem(directive, source, index);
      return problem === undefined ? [] : [problem];
    });
  });
}

function reportUriProblems(reportUri: string | undefined): string[] {
  if (reportUri === undefined) {
    return [];
  }
  if (!isHttpsUrlOrRootPath(reportUri)) {
    return [
      `security.csp.reportUri: must be an https:// URL or start with a single "/": ${reportUri}`,
    ];
  }
  if (!VISIBLE_ASCII.test(reportUri) || POLICY_SEPARATOR.test(reportUri)) {
    return [
      `security.csp.reportUri: must be one URL without ';', ',', spaces or non-ASCII characters: ${reportUri}`,
    ];
  }
  return [];
}

function cspProblems(csp: GatoCsp): string[] {
  return [
    ...modeProblems(csp.mode),
    ...directivesProblems(csp.directives ?? {}),
    ...reportUriProblems(csp.reportUri),
  ];
}

function allowedHostsProblems(allowedHosts: readonly string[]): string[] {
  return allowedHosts.flatMap((host, index) =>
    HOST_NAME_OR_WILDCARD.test(host)
      ? []
      : [
          `security.outbound.allowedHosts[${index}]: use a host name such as example.com or *.example.com`,
        ],
  );
}

function requestTenantGuardProblems(mode: string | undefined): string[] {
  if (
    mode === undefined ||
    (REQUEST_TENANT_GUARD_MODES as readonly string[]).includes(mode)
  ) {
    return [];
  }
  return [`security.requestTenantGuard: must be "warn" or "error": ${mode}`];
}

export function requestTenantGuardOf(
  config: GatoConfig,
): RequestTenantGuardMode {
  const mode = config.security?.requestTenantGuard;
  return mode === undefined || mode === "warn" ? "warn" : "error";
}

export function securityProblems(config: GatoConfig): string[] {
  const security = config.security ?? {};
  return [
    ...headersProblems(security.headers ?? {}),
    ...(security.csp === undefined ? [] : cspProblems(security.csp)),
    ...allowedHostsProblems(security.outbound?.allowedHosts ?? []),
    ...requestTenantGuardProblems(security.requestTenantGuard),
  ];
}
