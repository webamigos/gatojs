"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { assignInquiryCommand } from "../services/commands/assign-inquiry-command";
import { LabelledField } from "./labelled-field";
import { useInquiriesAction } from "./use-inquiries-action";

interface OwnerFieldProps {
  inquiryId: string;
  owner: SelectOption | null;
  members: readonly SelectOption[];
}

export function OwnerField({ inquiryId, owner, members }: OwnerFieldProps) {
  const t = useTranslations("inquiries");
  const router = useRouter();
  const { send, isBusy, dialog } = useInquiriesAction();

  function assign(ownerId: string | null) {
    void send(assignInquiryCommand, { id: inquiryId, ownerId }, () => {
      toast.success(t("owner-saved"));
      router.refresh();
    });
  }

  return (
    <>
      <LabelledField label={t("col-owner")}>
        {(control) => (
          <SearchableSelect
            {...control}
            placeholder={t("owner-nobody")}
            value={owner?.value ?? null}
            selected={owner}
            onChange={assign}
            options={members}
            readOnly={isBusy}
            className="w-full sm:max-w-sm"
          />
        )}
      </LabelledField>
      {dialog}
    </>
  );
}
