"use client";

import { useTranslations } from "next-intl";
import type { UserTableRowActionProps } from "@/features/users/contracts/user-account.types";

export default function NoteAction({ userId }: UserTableRowActionProps) {
  const t = useTranslations("people");
  return (
    <button type="button" value={userId}>
      {t("add-note")}
    </button>
  );
}
