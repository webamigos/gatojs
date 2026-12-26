"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { disconnectCommand } from "../services/commands/disconnect-command";

interface DisconnectButtonProps {
  clientId: string;
  appName: string;
  sectionTitleId: string;
}

export function DisconnectButton({
  clientId,
  appName,
  sectionTitleId,
}: DisconnectButtonProps) {
  const t = useTranslations();
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function disconnect(): Promise<void> {
    if (
      running.current ||
      !(await confirm({
        title: t("mcp.connections-disconnect-confirm", { name: appName }),
        action: t("mcp.connections-disconnect"),
        destructive: true,
      }))
    ) {
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const result = await run(disconnectCommand, { clientId });
      if (result === null) {
        return;
      }
      if (result.success) {
        toast.success(t("mcp.connections-disconnected", { name: appName }));
        // WHY: this button leaves the page together with its app.
        document.getElementById(sectionTitleId)?.focus();
      } else {
        toast.error(result.error);
      }
      router.refresh();
    } catch {
      toast.error(t("errors.connection"));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <BusyButton
        type="button"
        variant="outline"
        size="sm"
        busy={busy}
        aria-label={t("mcp.connections-disconnect-app", { name: appName })}
        onClick={disconnect}
      >
        {t("mcp.connections-disconnect")}
      </BusyButton>
      {confirmDialog}
      {dialog}
    </>
  );
}
