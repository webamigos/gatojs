"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { OperationResult } from "@/shared/types/common";

type ContactsCommand<TInput, TData> = (
  input: TInput,
  confirmation?: unknown,
) => Promise<OperationResult<TData>>;

export function useContactsAction() {
  const te = useTranslations("errors");
  const { run, dialog } = useServiceModeAction();
  const [isBusy, setIsBusy] = useState(false);
  const [code, setCode] = useState<string>();

  async function send<TInput, TData>(
    command: ContactsCommand<TInput, TData>,
    input: TInput,
    onSaved: (data: TData | undefined) => void,
  ): Promise<void> {
    setIsBusy(true);
    setCode(undefined);
    try {
      const result = await run(command, input);
      if (result === null) {
        return;
      }
      if (result.success) {
        onSaved(result.data);
        return;
      }
      setCode(result.code);
      if (result.code !== "core.record-changed") {
        toast.error(result.error ?? te("generic"));
      }
    } catch {
      toast.error(te("connection"));
    } finally {
      setIsBusy(false);
    }
  }

  const forgetCode = () => setCode(undefined);

  return { send, code, forgetCode, isBusy, dialog };
}
