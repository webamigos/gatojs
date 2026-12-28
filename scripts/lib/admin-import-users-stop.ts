const STOP_SIGNALS = ["SIGINT", "SIGTERM"] as const;

export interface StopSignals {
  received(): boolean;
  ignore(): void;
}

// WHY: npm and tsx can pass one Ctrl+C on several times, so a repeated signal must not end the process.
export function listenForStop(log: (line: string) => void): StopSignals {
  let stopped = false;
  const stop = () => {
    if (!stopped) {
      stopped = true;
      log("Stopping after the current person...");
    }
  };
  STOP_SIGNALS.forEach((signal) => process.on(signal, stop));
  return {
    received: () => stopped,
    ignore: () => STOP_SIGNALS.forEach((signal) => process.off(signal, stop)),
  };
}
