import { useSyncExternalStore } from "react";
import { GLOBALS_UPDATED, SET_GLOBALS } from "storybook/internal/core-events";
import type { addons as previewAddons } from "storybook/preview-api";
import { onSystemThemeChange, themeOf, type Theme } from "./theme";

type Channel = Pick<ReturnType<typeof previewAddons.getChannel>, "on">;

const listeners = new Set<() => void>();
let choice: unknown;

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function followThemeChoice(channel: Channel): void {
  const remember = ({ globals }: { globals: { theme?: unknown } }) => {
    choice = globals.theme;
    notify();
  };
  channel.on(SET_GLOBALS, remember);
  channel.on(GLOBALS_UPDATED, remember);
  onSystemThemeChange(notify);
}

export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentTheme(): Theme {
  return themeOf(choice);
}

export function useCurrentTheme(): Theme {
  return useSyncExternalStore(onThemeChange, currentTheme);
}
