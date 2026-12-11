import type {
  DevtoolsEntry,
  PermissionEntryData,
} from "@/shared/lib/devtools/kinds";
import type { RowBadge } from "./message";

export type PermissionRowView = {
  title: string;
  badge: RowBadge;
  subtitle: string;
  reason: PermissionEntryData["reason"];
};

export function permissionRow(entry: DevtoolsEntry): PermissionRowView {
  const data = entry.data as PermissionEntryData;
  return {
    title: data.key,
    badge: data.allowed ? "allowed" : "denied",
    subtitle: data.source,
    reason: data.reason,
  };
}
