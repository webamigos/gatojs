import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { STATUS_BADGES, type QuoteStatus } from "../contracts/quote-status";

export function StatusBadge({ status }: { status: QuoteStatus }) {
  const t = useTranslations("quotes");
  return <Badge variant={STATUS_BADGES[status]}>{t(`status-${status}`)}</Badge>;
}
