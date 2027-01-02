import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { STATUS_BADGES, type InquiryStatus } from "../contracts/inquiry-status";

export function StatusBadge({ status }: { status: InquiryStatus }) {
  const t = useTranslations("inquiries");
  return <Badge variant={STATUS_BADGES[status]}>{t(`status-${status}`)}</Badge>;
}
