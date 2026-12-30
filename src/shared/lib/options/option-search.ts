import type { SearchOptions } from "./option-page";
import type { SelectOption } from "./select-option";

export const SEARCH_DELAY_MS = 250;

export interface OptionSearchState {
  phase: "searching" | "ready" | "failed";
  options: readonly SelectOption[];
  hasMore: boolean;
}

export interface OptionSearch {
  state: () => OptionSearchState;
  subscribe: (listener: () => void) => () => void;
  open: (search: SearchOptions, text: string) => void;
  type: (search: SearchOptions, text: string) => void;
  retry: (search: SearchOptions) => void;
  close: () => void;
}

const NO_OPTIONS: OptionSearchState = {
  phase: "ready",
  options: [],
  hasMore: false,
};

async function readAnswer(
  search: SearchOptions,
  text: string,
  signal: AbortSignal,
): Promise<OptionSearchState> {
  try {
    const { options, hasMore } = await search(text, signal);
    return { phase: "ready", options, hasMore };
  } catch {
    return { ...NO_OPTIONS, phase: "failed" };
  }
}

export function createOptionSearch(): OptionSearch {
  const listeners = new Set<() => void>();
  let state = NO_OPTIONS;
  let searchedText = "";
  let running = new AbortController();
  let delay: ReturnType<typeof setTimeout> | undefined;

  function change(next: OptionSearchState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function close() {
    clearTimeout(delay);
    running.abort();
  }

  function begin(text: string, shown: OptionSearchState) {
    close();
    searchedText = text;
    change({ ...shown, phase: "searching" });
  }

  async function run(search: SearchOptions) {
    running = new AbortController();
    const { signal } = running;
    const answer = await readAnswer(search, searchedText, signal);
    if (!signal.aborted) {
      change(answer);
    }
  }

  return {
    state: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open(search, text) {
      begin(text.trim(), NO_OPTIONS);
      void run(search);
    },
    type(search, text) {
      const typed = text.trim();
      if (typed === searchedText) {
        return;
      }
      begin(typed, state);
      delay = setTimeout(() => void run(search), SEARCH_DELAY_MS);
    },
    retry(search) {
      begin(searchedText, state);
      void run(search);
    },
    close,
  };
}
