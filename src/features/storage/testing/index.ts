import "server-only";
import { overrideStorage } from "../services/storage";
import {
  createInMemoryStorage,
  type InMemoryStorage,
} from "./in-memory-storage";

export { createInMemoryStorage } from "./in-memory-storage";
export type { InMemoryStorage } from "./in-memory-storage";

let active: InMemoryStorage | undefined;

export function useInMemoryStorage(storage?: InMemoryStorage): {
  storage: InMemoryStorage;
  reset(): void;
} {
  const installed = storage ?? createInMemoryStorage();
  const previous = active;
  overrideStorage(installed);
  active = installed;
  return {
    storage: installed,
    reset() {
      overrideStorage(previous);
      active = previous;
    },
  };
}
