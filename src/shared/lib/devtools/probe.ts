export const DEVTOOLS_SINK_KEY = Symbol.for("gatojs.devtools.sink");

export interface DevtoolsSink {
  record(kind: string, data: unknown): void;
}

interface InstalledSink {
  sink: DevtoolsSink;
  onError: (kind: string) => void;
  reportedKinds: Set<string>;
}

type SinkHolder = { [DEVTOOLS_SINK_KEY]?: InstalledSink };

const holder = globalThis as SinkHolder;

export function installDevtoolsSink(
  sink: DevtoolsSink,
  onError: (kind: string) => void,
): void {
  holder[DEVTOOLS_SINK_KEY] = { sink, onError, reportedKinds: new Set() };
}

export function removeDevtoolsSink(): void {
  delete holder[DEVTOOLS_SINK_KEY];
}

function attempt(run: () => void, onFailure?: () => void): void {
  try {
    run();
  } catch {
    onFailure?.();
  }
}

function reportOnce(installed: InstalledSink, kind: string): void {
  if (installed.reportedKinds.has(kind)) {
    return;
  }
  installed.reportedKinds.add(kind);
  attempt(() => installed.onError(kind));
}

export const devtoolsProbe = {
  isActive(): boolean {
    return holder[DEVTOOLS_SINK_KEY] !== undefined;
  },
  record(kind: string, build: () => unknown): void {
    const installed = holder[DEVTOOLS_SINK_KEY];
    if (!installed) {
      return;
    }
    attempt(
      () => installed.sink.record(kind, build()),
      () => reportOnce(installed, kind),
    );
  },
};
