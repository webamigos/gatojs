"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

const DEFAULT_INTERVAL_MS = 5000;
const MIN_INTERVAL_MS = 1000;
const LOAD_TIMEOUT_MS = 30_000;
const MAX_RETRY_DELAY_MS = 30_000;
const MAX_FAILURES_IN_A_ROW = 5;

interface PolledStateOptions<T> {
  initial: T;
  load: () => Promise<T>;
  isDone: (state: T) => boolean;
  intervalMs?: number;
}

interface PolledState<T> {
  state: T;
  failed: boolean;
  refresh: () => void;
}

interface PollerOptions<T> {
  load: () => Promise<T>;
  isDone: (state: T) => boolean;
  delayAfter: (failures: number) => number;
  onState: (state: T) => void;
  onFailedChange: (failed: boolean) => void;
}

interface Poller {
  start: () => void;
  refresh: () => void;
  stop: () => void;
}

type Timer = ReturnType<typeof setTimeout>;

type Phase =
  | { name: "stopped" }
  | { name: "waiting"; dueAt: number; timer: Timer }
  | { name: "paused"; dueAt: number }
  | { name: "loading"; timer: Timer };

function createPoller<T>(options: PollerOptions<T>): Poller {
  let phase: Phase = { name: "stopped" };
  let failures = 0;

  const enter = (next: Phase) => {
    if ("timer" in phase) {
      clearTimeout(phase.timer);
    }
    phase = next;
  };

  const waitUntil = (dueAt: number) => {
    if (document.hidden) {
      enter({ name: "paused", dueAt });
      return;
    }
    const timer = setTimeout(callLoad, dueAt - performance.now());
    enter({ name: "waiting", dueAt, timer });
  };

  const scheduleNext = () =>
    waitUntil(performance.now() + options.delayAfter(failures));

  const countFailure = () => {
    failures += 1;
    if (failures === MAX_FAILURES_IN_A_ROW) {
      enter({ name: "stopped" });
      options.onFailedChange(true);
    } else {
      scheduleNext();
    }
  };

  const callLoad = async () => {
    if (document.hidden) {
      enter({ name: "paused", dueAt: performance.now() });
      return;
    }
    const thisCall: Phase = {
      name: "loading",
      timer: setTimeout(countFailure, LOAD_TIMEOUT_MS),
    };
    enter(thisCall);
    try {
      const state = await options.load();
      if (phase !== thisCall) {
        return;
      }
      const done = options.isDone(state);
      failures = 0;
      options.onState(state);
      if (done) {
        enter({ name: "stopped" });
      } else {
        scheduleNext();
      }
    } catch {
      if (phase === thisCall) {
        countFailure();
      }
    }
  };

  const followVisibility = () => {
    if (document.hidden && phase.name === "waiting") {
      enter({ name: "paused", dueAt: phase.dueAt });
    } else if (!document.hidden && phase.name === "paused") {
      if (failures === 0) {
        void callLoad();
      } else {
        waitUntil(phase.dueAt);
      }
    }
  };
  document.addEventListener("visibilitychange", followVisibility);

  return {
    start: scheduleNext,
    refresh: () => {
      failures = 0;
      options.onFailedChange(false);
      void callLoad();
    },
    stop: () => {
      document.removeEventListener("visibilitychange", followVisibility);
      enter({ name: "stopped" });
    },
  };
}

export function usePolledState<T>({
  initial,
  load,
  isDone,
  intervalMs = DEFAULT_INTERVAL_MS,
}: PolledStateOptions<T>): PolledState<T> {
  const [state, setState] = useState<T>(() => initial);
  const [failed, setFailed] = useState(false);
  const pollerRef = useRef<Poller | null>(null);

  const loadNewest = useEffectEvent(() => load());
  const isDoneNow = useEffectEvent((next: T) => isDone(next));
  const shouldStart = useEffectEvent(() => !failed && !isDone(state));
  const delayAfter = useEffectEvent((failures: number) => {
    const baseMs = intervalMs >= MIN_INTERVAL_MS ? intervalMs : MIN_INTERVAL_MS;
    return Math.max(
      baseMs,
      Math.min(baseMs * 2 ** failures, MAX_RETRY_DELAY_MS),
    );
  });

  useEffect(() => {
    const poller = createPoller<T>({
      load: () => loadNewest(),
      isDone: (next) => isDoneNow(next),
      delayAfter: (failures) => delayAfter(failures),
      onState: (next) => setState(() => next),
      onFailedChange: setFailed,
    });
    pollerRef.current = poller;
    if (shouldStart()) {
      poller.start();
    }
    return () => {
      poller.stop();
      pollerRef.current = null;
    };
  }, []);

  const refresh = useCallback(() => pollerRef.current?.refresh(), []);

  return { state, failed, refresh };
}
