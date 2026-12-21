import type {
  DevtoolsEntry,
  PermissionEntryData,
} from "@/shared/lib/devtools/kinds";
import { recordOf, textOf, type RowBadge } from "./message";

export type PermissionRowView = {
  title: string;
  badge: RowBadge;
  subtitle: string;
  reason: PermissionEntryData["reason"];
  memberRole: string | null;
};

export function permissionRow(entry: DevtoolsEntry): PermissionRowView {
  const data = recordOf(entry.data);
  return {
    title: textOf(data.key),
    badge: data.allowed === true ? "allowed" : "denied",
    subtitle: textOf(data.source),
    reason: (data.reason ??
      "unknown-permission") as PermissionRowView["reason"],
    memberRole: typeof data.memberRole === "string" ? data.memberRole : null,
  };
}
