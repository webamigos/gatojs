import {
  DEFAULT_SETTINGS,
  readSettings,
  writeSettings,
  type Settings,
} from "../contracts/storage";

export type SettingsStore = {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => Settings;
  getServerSnapshot: () => Settings;
  update: (change: (current: Settings) => Settings) => void;
};

export function createSettingsStore(): SettingsStore {
  let current: Settings | null = null;
  const listeners = new Set<() => void>();

  const getSnapshot = () => {
    current ??= readSettings();
    return current;
  };

  return {
    subscribe: (listener) => {
      writeSettings(getSnapshot());
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot,
    getServerSnapshot: () => DEFAULT_SETTINGS,
    update: (change) => {
      current = change(getSnapshot());
      writeSettings(current);
      listeners.forEach((listener) => listener());
    },
  };
}
