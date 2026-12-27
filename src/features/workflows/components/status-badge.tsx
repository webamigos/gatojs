import { Badge } from "@/components/ui/badge";
import type { StatusView } from "../contracts/status-view.types";

interface StatusBadgeProps {
  view: StatusView;
  note?: string;
}

export function StatusBadge({ view, note }: StatusBadgeProps) {
  return (
    <Badge variant={view.badge}>
      {note === undefined ? view.label : `${view.label} · ${note}`}
    </Badge>
  );
}
