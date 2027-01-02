import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { QuoteStatus } from "../contracts/quote-status";

const COLORS = {
  draft: "outline",
  pending_approval: "warning",
  approved: "secondary",
  sent: "secondary",
  accepted: "success",
  rejected: "destructive",
  expired: "outline",
  superseded: "outline",
} as const satisfies Record<QuoteStatus, string>;

export function StatusBadge({ status }: { status: QuoteStatus }) {
  const t = useTranslations("quotes");
  return <Badge variant={COLORS[status]}>{t(`status-${status}`)}</Badge>;
}
