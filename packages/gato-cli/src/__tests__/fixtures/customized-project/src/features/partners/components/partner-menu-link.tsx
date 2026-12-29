"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";

export default function PartnerMenuLink({
  closeMenu,
}: {
  closeMenu: () => void;
}): ReactNode {
  const t = useTranslations("partners");
  return (
    <Link
      href="/partners"
      onClick={closeMenu}
      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm"
    >
      {t("nav")}
    </Link>
  );
}
