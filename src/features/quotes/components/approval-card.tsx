import { useTranslations } from "next-intl";
import type { ApprovalReason } from "../contracts/approval-reason";
import { SectionCard } from "./section-card";

export function ApprovalCard({
  reasons,
}: {
  reasons: readonly ApprovalReason[];
}) {
  const t = useTranslations("quotes");
  return (
    <SectionCard title={t("section-approval")}>
      <div className="space-y-2">
        <p>{t("approval-needed")}</p>
        <ul className="list-disc space-y-1 pl-5">
          {reasons.map((reason) => (
            <li key={reason}>{t(`reason-${reason}`)}</li>
          ))}
        </ul>
      </div>
    </SectionCard>
  );
}
