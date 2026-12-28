"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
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
  useRowMayLeave,
} from "@/shared/hooks/use-row-focus";
import { cn } from "@/shared/lib/utils";
import type { OperationResult } from "@/shared/types/common";
import type { TransitionView } from "../contracts/status-view.types";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import {
  formOf,
  transitionsWithForms,
  type TransitionForm,
  type TransitionForms,
} from "./transition-forms";
import { TransitionReasonDialog } from "./transition-reason-dialog";

export type { TransitionFormProps } from "./transition-forms";

type ChangedStatus = Pick<StatusTransition, "from" | "to">;

interface TransitionActionsProps {
  action: (
    input: TransitionInput,
    confirmation?: unknown,
  ) => Promise<OperationResult<StatusTransition>>;
  recordId: string;
  recordLabel?: string;
  status: string;
  transitions: readonly TransitionView[];
  summary?: ReactNode;
  forms?: TransitionForms;
  onChanged?: (change: ChangedStatus) => void;
}

interface AskedTransition {
  opening: number;
  recordId: string;
  recordLabel?: string;
  transition: TransitionView;
  summary: ReactNode;
  form: TransitionForm | null;
  from: string;
}

const REFUSALS_WITHOUT_RETRY: ReadonlySet<string | undefined> = new Set([
  "workflows.status-changed",
  "workflows.transition-not-allowed",
  "workflows.record-not-found",
  "workflows.record-changed",
  "workflows.already-approved",
  "workflows.approval-not-needed",
  "core.denied",
  "core.impersonation-blocked",
]);

const NO_FORMS: TransitionForms = {};

const NOTHING_TO_SHOW: ReadonlySet<ReactNode> = new Set([
  undefined,
  null,
  true,
  false,
  "",
]);

function hasContent(summary: ReactNode): boolean {
  return Array.isArray(summary)
    ? summary.length > 0
    : !NOTHING_TO_SHOW.has(summary);
}

function chosen({
  name,
  approval,
}: TransitionView): Pick<TransitionInput, "transition" | "round"> {
  return {
    transition: name,
    ...(approval !== undefined && { round: approval.round }),
  };
}

export function TransitionActions({
  action,
  recordId,
  recordLabel,
  status,
  transitions: allowedTransitions,
  summary,
  forms = NO_FORMS,
  onChanged,
}: TransitionActionsProps) {
  const transitions = transitionsWithForms(allowedTransitions, forms);
  const t = useTranslations("workflows");
  const te = useTranslations("errors");
  const router = useRouter();
  const rowMayLeave = useRowMayLeave();
  const { run, dialog: serviceModeDialog } = useServiceModeAction();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [asked, setAsked] = useState<AskedTransition | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const menuOff = busy || refreshing;
  const menuOrItsPlace = useFocusAfterBusy(menuOff && !dialogOpen);
  const hasMenu = transitions.length > 0;
  const [hadMenu, setHadMenu] = useState(hasMenu);

  if (hasMenu && !hadMenu) {
    setHadMenu(true);
  }

  if (!hasMenu && !hadMenu) {
    return null;
  }

  function labelWithProgress({ label, approval }: TransitionView): string {
    return approval !== undefined && approval.needed > 1
      ? `${label} (${t("approval-progress", { given: approval.given, needed: approval.needed })})`
      : label;
  }

  async function send(
    input: TransitionInput,
  ): Promise<OperationResult<StatusTransition> | null> {
    try {
      return await run(action, input);
    } catch {
      toast.error(te("connection"));
      return null;
    }
  }

  function showResult(
    { recordId: changedId, from: askedFrom }: TransitionInput,
    askedTo: string,
    result: OperationResult<StatusTransition>,
  ): void {
    if (result.success || REFUSALS_WITHOUT_RETRY.has(result.code)) {
      setDialogOpen(false);
    }
    if (result.success) {
      const { from, to }: ChangedStatus = result.data ?? {
        from: askedFrom,
        to: askedTo,
      };
      toast.success(t(from === to ? "toast-approval-saved" : "toast-changed"));
      onChanged?.({ from, to });
    } else {
      toast.error(result.error ?? te("generic"));
    }
    rowMayLeave(changedId, "menu");
    startRefresh(() => router.refresh());
  }

  async function change(input: TransitionInput, to: string): Promise<void> {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const result = await send(input);
      if (result !== null) {
        showResult(input, to, result);
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function choose(transition: TransitionView): void {
    const { reason, destructive, approval, fields = [] } = transition;
    const form = formOf(transition, forms);
    const asksForValues = form !== null || fields.length > 0;
    const showsSummary = approval !== undefined && hasContent(summary);
    if (reason !== null || destructive || showsSummary || asksForValues) {
      setAsked({
        opening: (asked?.opening ?? 0) + 1,
        recordId,
        recordLabel,
        transition,
        summary: showsSummary ? summary : null,
        form,
        from: status,
      });
      setDialogOpen(true);
    } else {
      void change(
        { recordId, from: status, ...chosen(transition) },
        transition.to,
      );
    }
  }

  return (
    <>
      {hasMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            {...rowControlProps("menu", recordId)}
            ref={menuOrItsPlace}
            aria-label={
              recordLabel && t("change-status-of", { record: recordLabel })
            }
            disabled={menuOff}
            className={cn(buttonVariants({ variant: "outline" }))}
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
                <span className="min-w-0 wrap-anywhere">
                  {labelWithProgress(transition)}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span ref={menuOrItsPlace} tabIndex={-1} className="sr-only">
          {recordLabel
            ? t("no-more-changes-of", { record: recordLabel })
            : t("no-more-changes")}
        </span>
      )}
      {asked !== null && (
        <TransitionReasonDialog
          key={asked.opening}
          transition={asked.transition}
          title={labelWithProgress(asked.transition)}
          recordLabel={asked.recordLabel}
          summary={asked.summary}
          form={asked.form}
          open={dialogOpen}
          busy={busy}
          menuButton={menuOrItsPlace}
          onClose={() => setDialogOpen(false)}
          onConfirm={(answer) =>
            change(
              {
                recordId: asked.recordId,
                from: asked.from,
                ...chosen(asked.transition),
                ...answer,
              },
              asked.transition.to,
            )
          }
        />
      )}
      {serviceModeDialog}
    </>
  );
}
