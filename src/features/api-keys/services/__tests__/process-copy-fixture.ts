import { vi } from "vitest";

export function clearSharedState(): void {
  for (const key of Object.getOwnPropertySymbols(globalThis)) {
    if (Symbol.keyFor(key)?.startsWith("gatojs.")) {
      Reflect.deleteProperty(globalThis, key);
    }
  }
}

export function loadModuleCopy<T>(load: () => Promise<T>): Promise<T> {
  vi.resetModules();
  return load();
}

export function loadInNewProcess<T>(load: () => Promise<T>): Promise<T> {
  clearSharedState();
  return loadModuleCopy(load);
}
