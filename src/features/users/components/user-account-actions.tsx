"use client";

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/routing";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { rowControlProps, useRowMayLeave } from "@/shared/hooks/use-row-focus";
import { accountActionRefusal } from "@/shared/lib/auth/account-action-policy";
import { cn } from "@/shared/lib/utils";
import type { OperationResult } from "@/shared/types/common";
import type { UserAccountListItem } from "../contracts/user-account.types";
import { resetTwoFactorCommand } from "../services/commands/reset-two-factor-command";
import { revokeUserSessionsCommand } from "../services/commands/revoke-user-sessions-command";
import { sendPasswordResetCommand } from "../services/commands/send-password-reset-command";
import { unbanUserCommand } from "../services/commands/unban-user-command";
import type { UserAccountViewer } from "./user-account-columns";
import { SuspendUserDialog } from "./suspend-user-dialog";

type PendingAction =
  "suspend" | "unsuspend" | "send-reset" | "revoke" | "reset-two-factor";
type ConfirmedAction = Exclude<PendingAction, "suspend">;
type CommandResult = OperationResult<unknown> & { warning?: "mail-failed" };

const CONFIRM_KEYS = {
  unsuspend: "confirm-unsuspend",
  "send-reset": "confirm-send-reset",
  revoke: "confirm-revoke",
  "reset-two-factor": "confirm-reset-two-factor",
} as const satisfies Record<ConfirmedAction, string>;

const SUCCESS_KEYS = {
  unsuspend: "toast-unsuspended",
  "send-reset": "toast-reset-sent",
  revoke: "toast-sessions-revoked",
  "reset-two-factor": "toast-two-factor-reset",
} as const satisfies Record<ConfirmedAction, string>;

function mailFailedKey(action: ConfirmedAction) {
  return action === "reset-two-factor"
    ? "toast-two-factor-reset-mail-failed"
    : "toast-reset-mail-failed";
}

export function UserAccountActions({
  user,
  viewer,
}: {
  user: UserAccountListItem;
  viewer: UserAccountViewer;
}) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const router = useRouter();
  const rowMayLeave = useRowMayLeave();
  const serviceModeAction = useServiceModeAction();
  const [pending, setPending] = useState<PendingAction | null>(null);

  const refused =
    accountActionRefusal({
      actorId: viewer.userId,
      actorRole: viewer.role,
      targetId: user.id,
      targetRole: user.role,
    }) !== null;
  if (refused) {
    return null;
  }

  function runCommand(action: ConfirmedAction): Promise<CommandResult | null> {
    const input = { userId: user.id };
    if (action === "unsuspend") {
      return serviceModeAction.run(unbanUserCommand, input);
    }
    if (action === "send-reset") {
      return serviceModeAction.run(sendPasswordResetCommand, input);
    }
    if (action === "reset-two-factor") {
      return serviceModeAction.run(resetTwoFactorCommand, input);
    }
    return serviceModeAction.run(revokeUserSessionsCommand, input);
  }

  async function confirm(action: ConfirmedAction) {
    setPending(null);
    const result = await runCommand(action);
    if (result === null) {
      return;
    }
    if (!result.success) {
      toast.error(result.error ?? t("toast-action-error"));
      return;
    }
    if (result.warning === "mail-failed") {
      toast.warning(t(mailFailedKey(action)));
    } else {
      toast.success(t(SUCCESS_KEYS[action]));
    }
    rowMayLeave(user.id, "menu");
    router.refresh();
  }

  const confirmedAction =
    pending !== null && pending !== "suspend" ? pending : null;
  const resetsTwoFactor = confirmedAction === "reset-two-factor";

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          {...rowControlProps("menu", user.id)}
          aria-label={t("action-menu", { name: user.name })}
          disabled={viewer.impersonating === true}
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }))}
        >
          <MoreHorizontal className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {user.suspended ? (
            <DropdownMenuItem onClick={() => setPending("unsuspend")}>
              {t("action-unsuspend")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setPending("suspend")}>
              {t("action-suspend")}
            </DropdownMenuItem>
          )}
          {viewer.passwordEnabled !== false && (
            <DropdownMenuItem onClick={() => setPending("send-reset")}>
              {t("action-send-reset")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => setPending("revoke")}>
            {t("action-revoke-sessions")}
          </DropdownMenuItem>
          {viewer.twoFactorEnabled === true && user.twoFactorEnabled && (
            <DropdownMenuItem onClick={() => setPending("reset-two-factor")}>
              {t("action-reset-two-factor")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <SuspendUserDialog
        user={user}
        open={pending === "suspend"}
        onOpenChange={(open) => setPending(open ? "suspend" : null)}
      />

      <AlertDialog
        open={confirmedAction !== null}
        onOpenChange={(open) => !open && setPending(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmedAction &&
                t(CONFIRM_KEYS[confirmedAction], { name: user.name })}
            </AlertDialogTitle>
            <AlertDialogDescription
              className={cn(!resetsTwoFactor && "sr-only")}
            >
              {resetsTwoFactor ? (
                <>
                  <span className="block font-medium break-words text-foreground">
                    {user.email}
                  </span>
                  <span className="block">{t("reset-two-factor-hint")}</span>
                </>
              ) : (
                user.email
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmedAction && confirm(confirmedAction)}
            >
              {t("confirm-action")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {serviceModeAction.dialog}
    </>
  );
}
