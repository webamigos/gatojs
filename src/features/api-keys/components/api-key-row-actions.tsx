"use client";

import { createContext, useContext } from "react";
import { MoreHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@/i18n/routing";
import { rowControlProps } from "@/shared/hooks/use-row-focus";
import type { ApiKeyRow } from "../contracts/api-key.types";

export interface ApiKeyRowActionHandlers {
  disabled: boolean;
  onRevoke: (key: ApiKeyRow) => void;
  onDelete: (key: ApiKeyRow) => void;
}

export const ApiKeyRowActionsContext =
  createContext<ApiKeyRowActionHandlers | null>(null);

function useApiKeyRowActions(): ApiKeyRowActionHandlers {
  const actions = useContext(ApiKeyRowActionsContext);
  if (!actions) {
    throw new Error("The menu of an API key needs ApiKeyRowActionsContext");
  }
  return actions;
}

export function ApiKeyRowActions({ apiKey }: { apiKey: ApiKeyRow }) {
  const t = useTranslations("api-keys");
  const { disabled, onRevoke, onDelete } = useApiKeyRowActions();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        {...rowControlProps("menu", apiKey.id)}
        aria-label={t("action-menu", { name: apiKey.name })}
        className={buttonVariants({ variant: "ghost", size: "icon" })}
      >
        <MoreHorizontal aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-48">
        <DropdownMenuItem render={<Link href={`/api-keys/${apiKey.id}`} />}>
          {t("activity")}
        </DropdownMenuItem>
        {!apiKey.revokedAt && (
          <DropdownMenuItem
            disabled={disabled}
            onClick={() => onRevoke(apiKey)}
          >
            {t("revoke")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          variant="destructive"
          disabled={disabled}
          onClick={() => onDelete(apiKey)}
        >
          {t("delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
