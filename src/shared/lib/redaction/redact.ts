import { maskEmail } from "./mask-email";
import { errorTextWithoutArguments } from "./prisma-validation-error";
import { isRedactedKey, isSensitiveKey } from "./sensitive-keys";

export const REDACTED = "[REDACTED]";

export const REDACTION_LIMITS = {
  maxDepth: 6,
  maxArrayItems: 50,
  maxObjectKeys: 100,
  maxStringLength: 2000,
  maxEntryBytes: 32768,
} as const;

const TRUNCATED_KEY = "[TRUNCATED]";
// WHY: patterns read this far past the cut, so an address or token that crosses it is still
// replaced, while a huge string costs no more than a short one.
const SCAN_MARGIN = 512;
const MINIMUM_SECRET_LENGTH = 8;
// WHY: the shell sets these to a folder; "pwd" in their names would hide every path in a stack.
const WORKING_DIRECTORY_NAMES: readonly string[] = ["PWD", "OLDPWD"];
const AT_SIGN = /@/;
const JWT_PATTERN = /\beyJ[\w-]{1,4096}\.[\w-]{1,4096}\.[\w-]{1,4096}/g;
const URL_USER_INFO_PATTERN =
  /(\b[a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@]{1,4096}@/gi;
const BEARER_PATTERN = /\b(Bearer )[\w.~+/=-]{1,4096}/gi;
const SECRET_PARAMETER_PATTERN =
  /(?<![\w.])((?:better-auth\.session_token|access_token|api_key|x-amz-signature|x-amz-credential|token|secret|password)=)[^\s&;]{1,4096}/gi;
const STORAGE_LINK_PATTERN = /(\/api\/storage\/links\/)[\w.~%-]+/gi;
const SHARED_PATH_PATTERN =
  /(?:\/|%(?:25){0,3}2F)shared(?:\/|%(?:25){0,3}2F)[^\s?#]+/gi;
// WHY: folders of the code are named "shared" too, so only a segment as long as most of a token
// is hidden, and a path in a stack stays readable.
const SHARE_TOKEN_PATTERN = /(?<=\/|%(?:25){0,3}2F)[\w-]{40,}/gi;
// WHY: an id that starts with ":" or "[" is a route pattern such as "[id]", not a value.
const ONE_TIME_ID_PATTERN =
  /(\/(?:reset-password|accept-invitation)\/)(?![:[])[^\s/?#]+/gi;
// WHY: an encoded id ends at an encoded "/", "?", "#" or "&"; any other escape belongs to it.
const ENCODED_ONE_TIME_ID_PATTERN =
  /(%2F(?:reset-password|accept-invitation)%2F)(?![:[]|%3A|%5B)(?:[^\s/?#&%]|%(?!2F|3F|23|26))+/gi;
// WHY: a repeated `(?:\.label)+` tail leaves an equivalent mutant (masking keeps the domain);
// a greedy domain that backtracks to its last `.label` has none and masks every address the old one did.
export const EMAIL_PATTERN = /[\w.+-]{1,64}@[\w.-]{1,253}\.[\w-]{1,63}/g;
// WHY: the domain sits in a lookahead so the next address can start inside it ("a@b.c@d.e");
// consuming it hid that address from the first pass and made a second pass mask more.
const EMAIL_LOCAL_PART_PATTERN = /[\w.+-]{1,64}@(?=[\w.-]{1,253}\.[\w-])/g;

export type RedactOptions = {
  secretValues?: ReadonlyMap<string, string>;
  maskEmails?: boolean;
  sensitiveKeys?: readonly string[];
  maxStringLength?: number;
};

export function secretValuesFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): Map<string, string> {
  const secrets = new Map<string, string>();
  for (const [name, value] of Object.entries(env)) {
    const isSecretName =
      (isSensitiveKey(name) && !WORKING_DIRECTORY_NAMES.includes(name)) ||
      name === "DATABASE_URL";
    if (isSecretName && (value?.length ?? 0) >= MINIMUM_SECRET_LENGTH) {
      secrets.set(value as string, name);
    }
  }
  return secrets;
}

export function hideUrlCredentials(text: string): string {
  return text.replace(URL_USER_INFO_PATTERN, `$1${REDACTED}@`);
}

export function hideStorageLinkTokens(text: string): string {
  return text.replace(STORAGE_LINK_PATTERN, `$1${REDACTED}`);
}

export function hideShareLinkTokens(text: string): string {
  return text.replace(SHARED_PATH_PATTERN, (path) =>
    path.replace(SHARE_TOKEN_PATTERN, REDACTED),
  );
}

export function hideOneTimeIds(text: string): string {
  return text
    .replace(ONE_TIME_ID_PATTERN, `$1${REDACTED}`)
    .replace(ENCODED_ONE_TIME_ID_PATTERN, `$1${REDACTED}`);
}

function escapeForPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function longestFirst(secretValues: ReadonlyMap<string, string>): string[] {
  return [...secretValues.keys()]
    .filter((value) => value.length > 0)
    .sort((left, right) => right.length - left.length);
}

function secretValuePattern(values: readonly string[]): RegExp | null {
  if (values.length === 0) {
    return null;
  }
  return new RegExp(values.map(escapeForPattern).join("|"), "g");
}

function truncateString(
  text: string,
  unscannedLength: number,
  maxLength: number,
): string {
  const overflow = text.length + unscannedLength - maxLength;
  if (overflow <= 0) {
    return text;
  }
  return `${text.slice(0, maxLength)}[TRUNCATED ${overflow}]`;
}

function isContainer(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function toIsoString(date: Date): string {
  return Number.isNaN(date.getTime()) ? "Invalid Date" : date.toISOString();
}

export function redact(value: unknown, options: RedactOptions = {}): unknown {
  const secretValues = options.secretValues ?? new Map<string, string>();
  const secrets = longestFirst(secretValues);
  const secretPattern = secretValuePattern(secrets);
  const maxStringLength =
    options.maxStringLength ?? REDACTION_LIMITS.maxStringLength;
  const scanLength = maxStringLength + (secrets[0]?.length ?? 0) + SCAN_MARGIN;
  const ancestors = new Set<object>();

  function replaceSecretValues(text: string): string {
    return secretPattern
      ? text.replace(
          secretPattern,
          (match) => `[REDACTED:${secretValues.get(match)}]`,
        )
      : text;
  }

  function redactString(text: string): string {
    const scanned = text.slice(0, scanLength);
    const redacted = maskAddresses(
      hideUrlCredentials(
        hideOneTimeIds(
          hideShareLinkTokens(
            hideStorageLinkTokens(replaceSecretValues(scanned)),
          ),
        ).replace(JWT_PATTERN, "[REDACTED:JWT]"),
      )
        .replace(BEARER_PATTERN, "$1[REDACTED]")
        .replace(SECRET_PARAMETER_PATTERN, "$1[REDACTED]"),
    );
    return truncateString(
      redacted,
      text.length - scanned.length,
      maxStringLength,
    );
  }

  function maskAddresses(text: string): string {
    return options.maskEmails && AT_SIGN.test(text)
      ? text.replace(EMAIL_LOCAL_PART_PATTERN, maskEmail)
      : text;
  }

  function redactArray(
    items: unknown[],
    visitChild: (child: unknown) => unknown,
  ): unknown[] {
    const kept = items.slice(0, REDACTION_LIMITS.maxArrayItems).map(visitChild);
    const dropped = items.length - kept.length;
    return dropped > 0 ? [...kept, `[TRUNCATED ${dropped}]`] : kept;
  }

  function redactRecord(
    entries: [string, unknown][],
    visitChild: (child: unknown) => unknown,
  ): Record<string, unknown> {
    const kept = entries.slice(0, REDACTION_LIMITS.maxObjectKeys);
    const record = Object.fromEntries(
      kept.map(([key, entry]) => [
        maskAddresses(key),
        isRedactedKey(key, options.sensitiveKeys)
          ? REDACTED
          : visitChild(entry),
      ]),
    );
    const dropped = entries.length - kept.length;
    return dropped > 0 ? { ...record, [TRUNCATED_KEY]: dropped } : record;
  }

  function redactContainer(item: object, depth: number): unknown {
    const visitChild = (child: unknown) => visit(child, depth + 1);
    if (item instanceof Date) {
      return toIsoString(item);
    }
    if (item instanceof Uint8Array) {
      return `[Binary ${item.byteLength} bytes]`;
    }
    if (item instanceof Error) {
      const { name, message } = errorTextWithoutArguments(item);
      return redactRecord(
        [
          ["name", name],
          ["message", message],
        ],
        visitChild,
      );
    }
    if (item instanceof Set) {
      return redactArray([...item], visitChild);
    }
    if (Array.isArray(item)) {
      return redactArray(item, visitChild);
    }
    const entries =
      item instanceof Map
        ? [...item.entries()].map(([key, entry]): [string, unknown] => [
            String(key),
            entry,
          ])
        : Object.entries(item);
    return redactRecord(entries, visitChild);
  }

  function visit(item: unknown, depth: number): unknown {
    if (typeof item === "string") {
      return redactString(item);
    }
    if (typeof item === "bigint") {
      return item.toString();
    }
    if (typeof item === "function") {
      return "[Function]";
    }
    if (!isContainer(item)) {
      return item;
    }
    if (depth > REDACTION_LIMITS.maxDepth) {
      return "[MAX_DEPTH]";
    }
    if (ancestors.has(item)) {
      return "[Circular]";
    }
    ancestors.add(item);
    try {
      return redactContainer(item, depth);
    } finally {
      ancestors.delete(item);
    }
  }

  return visit(value, 0);
}

export function capEntryBytes(value: unknown): unknown {
  const bytes = new TextEncoder().encode(String(JSON.stringify(value))).length;
  return bytes > REDACTION_LIMITS.maxEntryBytes ? "[TRUNCATED]" : value;
}
