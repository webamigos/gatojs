import type { LogCapture } from "@/test/logs";

export function refusalLines(logs: LogCapture | undefined) {
  return (logs?.records ?? [])
    .filter(({ message }) => message === "[MCP] A connection was refused")
    .map(({ level, attributes }) => ({ level, attributes }));
}
