"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { OperationResult } from "@/shared/types/common";

export type WebhookCommand<TInput, TData> = (
  input: TInput,
  confirmation?: unknown,
) => Promise<OperationResult<TData>>;

interface Outcome<TData> {
  onSuccess: (data: TData | undefined) => void;
  onRefused?: (result: OperationResult<TData>) => void;
}

export type WebhookAction = ReturnType<typeof useWebhookAction>;

export function useWebhookAction() {
  const router = useRouter();
  const te = useTranslations("errors");
  const { run, dialog } = useServiceModeAction();
  const [busy, setBusy] = useState(false);

  function refusalMessage({ error }: OperationResult): string {
    return error ?? te("generic");
  }

  function showRefusal(result: OperationResult) {
    toast.error(refusalMessage(result));
  }

  async function execute<TInput, TData>(
    command: WebhookCommand<TInput, TData>,
    input: TInput,
    { onSuccess, onRefused = showRefusal }: Outcome<TData>,
  ): Promise<void> {
    setBusy(true);
    try {
      const result = await run(command, input);
      if (result === null) {
        return;
      }
      if (result.success) {
        onSuccess(result.data);
      } else {
        onRefused(result);
      }
      router.refresh();
    } catch {
      toast.error(te("connection"));
    } finally {
      setBusy(false);
    }
  }

  return { execute, refusalMessage, showRefusal, busy, dialog };
}
