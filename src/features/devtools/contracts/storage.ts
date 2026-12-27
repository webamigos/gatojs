import { BUTTON_EDGE_OFFSET } from "./layout";
import { DEFAULT_SHORTCUT } from "./shortcut";

export const STORAGE_KEY = "gato.devtools.v1";

export type Settings = {
  open: boolean;
  height: number | null;
  maximized: boolean;
  activeTab: string;
  shortcut: string;
  thisPageOnly: boolean;
  buttonOffset: number;
  hideButton: false;
};

export const DEFAULT_SETTINGS: Settings = {
  open: false,
  height: null,
  maximized: false,
  activeTab: "commands",
  shortcut: DEFAULT_SHORTCUT,
  thisPageOnly: false,
  buttonOffset: BUTTON_EDGE_OFFSET,
  hideButton: false,
};

type Fields = Record<string, unknown>;

function toFields(raw: string | null): Fields {
  try {
    const parsed: Fields | null = JSON.parse(String(raw));
    return parsed ?? {};
  } catch {
    return {};
  }
}

function booleanField(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function stringField(value: unknown, fallback: string): string {
  return typeof value === "string" && value !== "" ? value : fallback;
}

function numberField<T extends number | null>(
  value: unknown,
  fallback: T,
): number | T {
  return Number.isFinite(value) ? (value as number) : fallback;
}

export function parseSettings(raw: string | null): Settings {
  const fields = toFields(raw);
  return {
    open: booleanField(fields.open, DEFAULT_SETTINGS.open),
    height: numberField(fields.height, DEFAULT_SETTINGS.height),
    maximized: booleanField(fields.maximized, DEFAULT_SETTINGS.maximized),
    activeTab: stringField(fields.activeTab, DEFAULT_SETTINGS.activeTab),
    shortcut: stringField(fields.shortcut, DEFAULT_SETTINGS.shortcut),
    thisPageOnly: booleanField(
      fields.thisPageOnly,
      DEFAULT_SETTINGS.thisPageOnly,
    ),
    buttonOffset: numberField(
      fields.buttonOffset,
      DEFAULT_SETTINGS.buttonOffset,
    ),
    hideButton: false,
  };
}

export function parseStoredSettings(raw: string | null): Settings | null {
  try {
    const parsed: unknown = JSON.parse(String(raw));
    return typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? parseSettings(raw)
      : null;
  } catch {
    return null;
  }
}

export function readSettings(): Settings {
  try {
    return parseSettings(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function writeSettings(settings: Settings): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
