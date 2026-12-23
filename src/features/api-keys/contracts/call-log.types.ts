import type { LogPage } from "@/shared/components/log-pages/merge-log-pages";
import type { CallRow } from "@/shared/lib/call-log/call-record";

export type ApiKeyCallRow = Pick<
  CallRow,
  | "id"
  | "createdAt"
  | "operation"
  | "method"
  | "status"
  | "outcome"
  | "reason"
  | "durationMs"
  | "count"
>;

export type ApiKeyCallPage = LogPage<ApiKeyCallRow>;

export interface ApiKeyUsage {
  calls: number;
  limited: boolean;
}

export type ApiKeyUsageById = Record<string, ApiKeyUsage>;
