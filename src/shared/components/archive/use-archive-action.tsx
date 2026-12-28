"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { isFocusLost, useRowMayLeave } from "@/shared/hooks/use-row-focus";
import type { ArchivedRecord } from "@/shared/lib/archive/archive.schemas";
import type { OperationResult } from "@/shared/types/common";

export interface ArchiveActionInput {
  recordId: string;
  reason?: string;
}

export type ArchiveActionResult = OperationResult<ArchivedRecord>;

export interface ArchiveActionProps {
  action: (
    input: ArchiveActionInput,
    confirmation?: unknown,
  ) => Promise<ArchiveActionResult>;
  recordId: string;
  recordLabel?: string;
  onChanged?: () => void;
}

interface ArchiveActionOptions extends Pick<
  ArchiveActionProps,
  "action" | "recordId" | "onChanged"
> {
  successMessage: string;
  onResult?: (result: ArchiveActionResult) => void;
}

interface ArchiveAction {
  buttonRef: RefObject<HTMLButtonElement | null>;
  sending: boolean;
  busy: boolean;
  send: (input: ArchiveActionInput) => Promise<void>;
  dialog: ReactNode;
}

const replacedButton: { recordId: string | null } = { recordId: null };

// WHY: on the page of a record a refresh puts Restore in the place of Archive, or the other way
// round. React cleans up the old button and mounts the new one in one commit, so the note lives
// only until the microtask after it.
function useFocusOfReplacedButton(
  recordId: string,
  refreshing: boolean,
): RefObject<HTMLButtonElement | null> {
  const buttonRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (replacedButton.recordId === recordId && isFocusLost()) {
      buttonRef.current?.focus({ preventScroll: true });
    }
  }, [recordId]);

  useLayoutEffect(() => {
    if (!refreshing) {
      return;
    }
    return () => {
      replacedButton.recordId = recordId;
      queueMicrotask(() => {
        replacedButton.recordId = null;
      });
    };
  }, [recordId, refreshing]);

  return buttonRef;
}

export function useArchiveAction({
  action,
  recordId,
  onChanged,
  successMessage,
  onResult,
}: ArchiveActionOptions): ArchiveAction {
  const te = useTranslations("errors");
  const router = useRouter();
  const rowMayLeave = useRowMayLeave();
  const { run, dialog } = useServiceModeAction();
  const running = useRef(false);
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const buttonRef = useFocusOfReplacedButton(recordId, refreshing);

  function showResult(changedId: string, result: ArchiveActionResult): void {
    onResult?.(result);
    if (result.success) {
      toast.success(successMessage);
      onChanged?.();
    } else {
      toast.error(result.error ?? te("generic"));
    }
    rowMayLeave(changedId, "archive");
    startRefresh(() => router.refresh());
  }

  async function runAction(
    input: ArchiveActionInput,
  ): Promise<ArchiveActionResult | null> {
    try {
      return await run(action, input);
    } catch {
      toast.error(te("connection"));
      return null;
    }
  }

  async function send(input: ArchiveActionInput): Promise<void> {
    if (running.current) {
      return;
    }
    running.current = true;
    setSending(true);
    try {
      const result = await runAction(input);
      if (result !== null) {
        showResult(input.recordId, result);
      }
    } finally {
      running.current = false;
      setSending(false);
    }
  }

  return { buttonRef, sending, busy: sending || refreshing, send, dialog };
}
