"use client";

import { useSyncExternalStore } from "react";
import { devtoolsEntryStore } from "./entry-store-instance";
import { connectDevtoolsStream, type StreamStatus } from "./stream-client";
import { installWindowSink } from "./window-sink";

let streamStatus: StreamStatus = "connecting";

const stopNothing = (): void => undefined;

function subscribeToStream(notify: () => void): () => void {
  if (typeof window.EventSource === "undefined") {
    return stopNothing;
  }
  const connection = connectDevtoolsStream({
    fetch: window.fetch.bind(window),
    EventSource: window.EventSource,
    store: devtoolsEntryStore,
    onStatus: (status) => {
      streamStatus = status;
      notify();
    },
  });
  return connection.close;
}

function subscribeToWindowSink(): () => void {
  return installWindowSink(devtoolsEntryStore);
}

export function useWindowSink(): boolean {
  return useSyncExternalStore(
    subscribeToWindowSink,
    () => true,
    () => false,
  );
}

export function useDevtoolsStream(): StreamStatus {
  return useSyncExternalStore(
    subscribeToStream,
    () => streamStatus,
    () => "connecting",
  );
}
