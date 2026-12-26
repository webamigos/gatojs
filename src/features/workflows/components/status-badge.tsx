import { Badge } from "@/components/ui/badge";
import type { StatusView } from "../contracts/status-view.types";

export function StatusBadge({ view }: { view: StatusView }) {
  return <Badge variant={view.badge}>{view.label}</Badge>;
}
