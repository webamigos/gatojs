"use client";

import { useTranslations } from "next-intl";
import {
  AccountListToolbar,
  type AccountListToolbarProps,
} from "@/shared/components/list/account-list-toolbar";

type UsersToolbarProps = Pick<
  AccountListToolbarProps,
  "filters" | "update" | "setFilter" | "children"
>;

export function UsersToolbar(props: UsersToolbarProps) {
  const t = useTranslations("users");

  return (
    <AccountListToolbar
      data-slot="users-toolbar"
      searchLabel={t("search-label")}
      statusLabels={{
        all: t("filter-status-all"),
        suspended: t("filter-status-suspended"),
      }}
      {...props}
    />
  );
}
