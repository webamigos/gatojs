"use client";

import { useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import {
  rowControlProps,
  useFocusAfterBusy,
} from "@/shared/hooks/use-row-focus";
import type { OperationResult } from "@/shared/types/common";
import type { TransitionView } from "../contracts/status-view.types";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import { TransitionReasonDialog } from "./transition-reason-dialog";

interface TransitionActionsProps {
  action: (
    input: TransitionInput,
    confirmation?: unknown,
  ) => Promise<OperationResult<StatusTransition>>;
  recordId: string;
  status: string;
  transitions: readonly TransitionView[];
  onChanged?: () => void;
}

interface AskedTransition {
  opening: number;
  transition: TransitionView;
  from: string;
}

function needsDialog({ reason, destructive }: TransitionView): boolean {
  return reason !== null || destructive;
}

export function TransitionActions({
  action,
  recordId,
  status,
  transitions,
  onChanged,
}: TransitionActionsProps) {
  const t = useTranslations("workflows");
  const te = useTranslations("errors");
  const router = useRouter();
  const { run, dialog: serviceModeDialog } = useServiceModeAction();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<AskedTransition | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const menuButton = useFocusAfterBusy(busy && !dialogOpen);

  if (transitions.length === 0) {
    return null;
  }

  async function send(
    input: TransitionInput,
  ): Promise<OperationResult<StatusTransition> | null> {
    if (running.current) {
      return null;
    }
    running.current = true;
    setBusy(true);
    try {
      return await run(action, input);
    } catch {
      toast.error(te("connection"));
      return null;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function change(input: TransitionInput): Promise<void> {
    const result = await send(input);
    if (result === null) {
      return;
    }
    setDialogOpen(false);
    if (result.success) {
      toast.success(t("toast-changed"));
      onChanged?.();
    } else {
      toast.error(result.error ?? te("generic"));
    }
    router.refresh();
  }

  function choose(transition: TransitionView): void {
    if (needsDialog(transition)) {
      setAsked({
        opening: (asked?.opening ?? 0) + 1,
        transition,
        from: status,
      });
      setDialogOpen(true);
    } else {
      void change({ recordId, transition: transition.name, from: status });
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          {...rowControlProps("menu", recordId)}
          ref={menuButton}
          disabled={busy}
          className={buttonVariants({ variant: "outline" })}
        >
          {t("change-status")}
          <ChevronDown aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          {transitions.map((transition) => (
            <DropdownMenuItem
              key={transition.name}
              variant={transition.destructive ? "destructive" : "default"}
              onClick={() => choose(transition)}
            >
              <span className="min-w-0 wrap-anywhere">{transition.label}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {asked !== null && (
        <TransitionReasonDialog
          key={asked.opening}
          transition={asked.transition}
          open={dialogOpen}
          busy={busy}
          menuButton={menuButton}
          onClose={() => setDialogOpen(false)}
          onConfirm={(reason) =>
            change({
              recordId,
              transition: asked.transition.name,
              from: asked.from,
              ...(reason !== "" && { reason }),
            })
          }
        />
      )}
      {serviceModeDialog}
    </>
  );
}
