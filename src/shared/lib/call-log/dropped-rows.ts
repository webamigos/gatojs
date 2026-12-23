import { logger } from "@/shared/lib/logger";

export function warnAboutDroppedRows(count: number): void {
  logger.warn("[CALL LOG] Rows dropped", { count });
}
