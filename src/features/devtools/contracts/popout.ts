import { isCoreKind, type DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { redact } from "@/shared/lib/redaction/redact";
import { defaultLocale } from "@/i18n/config";

export const POPOUT_WINDOW_NAME = "gato-devtools";
export const POPOUT_FEATURES = "popup,width=1100,height=640";
export const POPOUT_CHANNEL = "gato-devtools";
export const POPOUT_PATH = "/gato-devtools";

export const CHANNEL_VERSION = 1;
const POPOUT_PATH_PATTERN = /^(\/[a-z]{2})?\/gato-devtools$/;

export type PopoutDeps = {
  open: (url: string, name: string, features: string) => Window | null;
};

export type PopoutResult =
  { status: "opened"; window: Window } | { status: "blocked" };

export function openPopout(deps: PopoutDeps, url: string): PopoutResult {
  const opened = deps.open(url, POPOUT_WINDOW_NAME, POPOUT_FEATURES);
  return opened === null
    ? { status: "blocked" }
    : { status: "opened", window: opened };
}

export function popoutUrl(locale: string): string {
  return locale === defaultLocale ? POPOUT_PATH : `/${locale}${POPOUT_PATH}`;
}

export function isPopoutPath(pathname: string | null): boolean {
  return POPOUT_PATH_PATTERN.test(String(pathname));
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === "string";
}

function isPlainObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEntry(value: unknown): value is DevtoolsEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.seq === "number" &&
    typeof entry.at === "string" &&
    typeof entry.kind === "string" &&
    isCoreKind(entry.kind) &&
    isPlainObject(entry.data) &&
    isNullableString(entry.session) &&
    isNullableString(entry.requestId) &&
    isNullableString(entry.page) &&
    isNullableString(entry.module) &&
    (entry.durationMs === null || typeof entry.durationMs === "number")
  );
}

export function parseChannelMessage(
  raw: unknown,
  epoch: string,
): DevtoolsEntry | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const message = raw as Record<string, unknown>;
  if (message.v !== CHANNEL_VERSION || message.epoch !== epoch) {
    return null;
  }
  return isEntry(message.entry)
    ? { ...message.entry, data: redact(message.entry.data) }
    : null;
}
