import { useTranslations } from "next-intl";
import type { RequestRow } from "../contracts/request.types";

export function RequestSummary({
  title,
  amount,
}: Pick<RequestRow, "title" | "amount">) {
  const t = useTranslations("requests");
  return (
    <div className="space-y-1">
      <p className="font-medium">{title}</p>
      <p className="tabular-nums">{t("current-amount", { amount })}</p>
    </div>
  );
}
