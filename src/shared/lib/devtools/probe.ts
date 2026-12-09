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

function reportOnce(installed: InstalledSink, kind: string): void {
  if (installed.reportedKinds.has(kind)) {
    return;
  }
  installed.reportedKinds.add(kind);
  try {
    installed.onError(kind);
  } catch {
    return;
  }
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
    try {
      installed.sink.record(kind, build());
    } catch {
      reportOnce(installed, kind);
    }
  },
};
