"use client";

import { useTranslations } from "next-intl";
import type { UserTableCellProps } from "@/features/users/contracts/user-account.types";

export default function ContactCell({ row }: UserTableCellProps) {
  const t = useTranslations("people");
  return (
    <a href={`mailto:${row.email}`}>{t("write-to", { name: row.name })}</a>
  );
}
