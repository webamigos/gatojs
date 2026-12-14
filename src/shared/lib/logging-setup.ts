import { configureLogging, type LogSink } from "@gatojs/observability";
import { configureLogRedaction } from "@/shared/lib/logger";
import {
  logRedactionKeysOf,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";

export const LOG_SINK_FLUSH_TIMEOUT_MS = 2000;

export function installLogging(input: {
  sinks: readonly LogSink[];
  config: GatoConfig;
  service?: string;
}): void {
  configureLogRedaction({ keys: logRedactionKeysOf(input.config) });
  configureLogging({ sinks: input.sinks, service: input.service });
}
