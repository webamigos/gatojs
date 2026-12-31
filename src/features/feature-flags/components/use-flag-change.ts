import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/routing";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { ServiceModeConfirmation } from "@/shared/lib/auth/service-mode";
import type { OperationResult } from "@/shared/types/common";

type FlagCommand<Input> = (
  input: Input,
  confirmation?: ServiceModeConfirmation,
) => Promise<OperationResult>;

export function useFlagChange() {
  const t = useTranslations("feature-flags");
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save<Input>(
    command: FlagCommand<Input>,
    input: Input,
  ): Promise<boolean> {
    setIsSaving(true);
    setError(null);
    try {
      const result = await run(command, input);
      if (result === null) {
        return false;
      }
      if (!result.success) {
        setError(result.error ?? t("errors.change-failed"));
        return false;
      }
      toast.success(t("saved"));
      router.refresh();
      return true;
    } catch {
      setError(t("errors.change-failed"));
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  return { save, isSaving, error, dialog };
}
