import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { RowBadge } from "../../contracts/views/message";

const VARIANT_BY_BADGE = {
  ok: "success",
  allowed: "success",
  failed: "destructive",
  denied: "destructive",
  rejected: "warning",
  truncated: "warning",
} as const;

export function ViewBadge({ badge }: { badge: RowBadge }) {
  const t = useTranslations("badges");
  return <Badge variant={VARIANT_BY_BADGE[badge]}>{t(badge)}</Badge>;
}
