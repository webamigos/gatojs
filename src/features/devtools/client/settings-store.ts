import {
  DEFAULT_SETTINGS,
  STORAGE_KEY,
  parseStoredSettings,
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

  const notify = () => listeners.forEach((listener) => listener());

  const takeFromOtherTab = (event: StorageEvent) => {
    const incoming =
      event.key === STORAGE_KEY ? parseStoredSettings(event.newValue) : null;
    if (incoming === null) {
      return;
    }
    const { open, height, maximized, activeTab } = getSnapshot();
    current = { ...incoming, open, height, maximized, activeTab };
    notify();
  };

  return {
    subscribe: (listener) => {
      writeSettings(getSnapshot());
      if (listeners.size === 0) {
        window.addEventListener("storage", takeFromOtherTab);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.removeEventListener("storage", takeFromOtherTab);
        }
      };
    },
    getSnapshot,
    getServerSnapshot: () => DEFAULT_SETTINGS,
    update: (change) => {
      current = change(getSnapshot());
      writeSettings(current);
      notify();
    },
  };
}
