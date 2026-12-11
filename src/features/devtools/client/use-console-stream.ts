"use client";

import { useEffect } from "react";
import { devtoolsEntryStore } from "./entry-store-instance";
import { connectDevtoolsStream } from "./stream-client";
import { installWindowSink } from "./window-sink";

const ignoreStatus = (): void => undefined;

export function useWindowSink(): void {
  useEffect(() => installWindowSink(devtoolsEntryStore), []);
}

export function useDevtoolsStream(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof window.EventSource === "undefined") {
      return undefined;
    }
    const connection = connectDevtoolsStream({
      fetch: window.fetch.bind(window),
      EventSource: window.EventSource,
      store: devtoolsEntryStore,
      onStatus: ignoreStatus,
    });
    return connection.close;
  }, [enabled]);
}
