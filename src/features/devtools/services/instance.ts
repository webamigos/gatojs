import { randomBytes } from "node:crypto";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
  devtoolsProbe,
} from "@/shared/lib/devtools/probe";
import { logger } from "@/shared/lib/logger";
import { secretValuesFromEnv } from "@/shared/lib/redaction/redact";
import { attribute } from "./attribution";
import { createCollector, type Collector } from "./collector";
import { envSchema } from "../env";
import { createSink } from "./sink";

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const SWEEP_INTERVAL_MS = 60_000;

type CollectorHolder = { [COLLECTOR_KEY]?: Collector };

const holder = globalThis as CollectorHolder;

export function removeSinkIfIdle(): void {
  if (getCollector().sessionCount() === 0) {
    removeDevtoolsSink();
  }
}

export function getCollector(): Collector {
  const existing = holder[COLLECTOR_KEY];
  if (existing) {
    return existing;
  }
  const collector = createCollector({
    now: () => new Date(),
    random: () => randomBytes(16).toString("hex"),
  });
  holder[COLLECTOR_KEY] = collector;
  setInterval(() => {
    collector.sweep();
    removeSinkIfIdle();
  }, SWEEP_INTERVAL_MS).unref();
  return collector;
}

function sqlParamsEnabled(): boolean {
  const parsed = envSchema.safeParse(process.env);
  return parsed.success && parsed.data.GATO_DEVTOOLS_SQL_PARAMS;
}

export function ensureSinkInstalled(): void {
  if (devtoolsProbe.isActive()) {
    return;
  }
  const sink = createSink(getCollector(), {
    secretValues: () => secretValuesFromEnv(process.env),
    attribute,
    sqlParams: sqlParamsEnabled,
    onUnknownKind: (kind) =>
      logger.warn("Dev console dropped an unknown kind", { kind }),
  });
  installDevtoolsSink(sink, (kind) =>
    logger.warn("Dev console sink failed", { kind }),
  );
}
