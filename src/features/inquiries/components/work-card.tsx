import { useTranslations } from "next-intl";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { InquiryDetails } from "../contracts/inquiry.types";
import { NoteForm } from "./note-form";
import { OwnerField } from "./owner-field";
import { SectionCard } from "./section-card";

interface WorkCardProps {
  inquiry: Pick<InquiryDetails, "id" | "owner" | "note">;
  members: readonly SelectOption[] | null;
}

export function WorkCard({ inquiry, members }: WorkCardProps) {
  const t = useTranslations("inquiries");
  const { id, owner, note } = inquiry;
  return (
    <SectionCard title={t("section-work")}>
      {members === null ? (
        <dl className="space-y-4">
          <div>
            <dt className="text-sm text-muted-foreground">{t("col-owner")}</dt>
            <dd>{owner?.label ?? t("owner-nobody")}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t("field-note")}</dt>
            <dd className="wrap-anywhere whitespace-pre-line">
              {note ?? t("note-empty")}
            </dd>
          </div>
        </dl>
      ) : (
        <div className="space-y-6">
          <OwnerField inquiryId={id} owner={owner} members={members} />
          <NoteForm key={note} inquiryId={id} note={note} />
        </div>
      )}
    </SectionCard>
  );
}
