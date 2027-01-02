"use client";

import { useState } from "react";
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

  const savedId = owner?.value ?? null;
  const [syncedId, setSyncedId] = useState(savedId);
  const [chosenId, setChosenId] = useState(savedId);

  if (savedId !== syncedId) {
    setSyncedId(savedId);
    setChosenId(savedId);
  }

  async function assign(ownerId: string | null): Promise<void> {
    let isSaved = false;
    setChosenId(ownerId);
    await send(assignInquiryCommand, { id: inquiryId, ownerId }, () => {
      isSaved = true;
      toast.success(t("owner-saved"));
      router.refresh();
    });
    if (!isSaved) {
      setChosenId(savedId);
    }
  }

  return (
    <>
      <LabelledField label={t("col-owner")}>
        {(control) => (
          <SearchableSelect
            {...control}
            placeholder={t("owner-nobody")}
            value={chosenId}
            selected={owner}
            onChange={(ownerId) => void assign(ownerId)}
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
