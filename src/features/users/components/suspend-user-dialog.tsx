"use client";

import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { z } from "zod";
import { useRouter } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FormError,
  FormField,
  FormHint,
  FormLabel,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { useRowMayLeave } from "@/shared/hooks/use-row-focus";
import { isUsersErrorCode } from "../contracts/error-codes";
import {
  BAN_DURATIONS,
  REASON_MAX_LENGTH,
  banUserSchema,
  type BanDuration,
  type BanUserValues,
} from "../contracts/user-suspension.schemas";
import type { UserAccountListItem } from "../contracts/user-account.types";
import { banUserCommand } from "../services/commands/ban-user-command";

const USERS_PREFIX = "users.";

type SuspendFormValues = z.input<typeof banUserSchema>;

const DURATION_LABEL_KEYS = {
  "1d": "duration-1d",
  "7d": "duration-7d",
  "30d": "duration-30d",
  indefinite: "duration-indefinite",
} as const satisfies Record<BanDuration, string>;

export function SuspendUserDialog({
  user,
  open,
  onOpenChange,
}: {
  user: Pick<UserAccountListItem, "id" | "name">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const router = useRouter();
  const rowMayLeave = useRowMayLeave();
  const serviceModeAction = useServiceModeAction();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<SuspendFormValues, unknown, BanUserValues>({
    resolver: zodResolver(banUserSchema),
    defaultValues: { userId: user.id, reason: "", duration: "indefinite" },
  });
  const reasonLength = useWatch({ control, name: "reason" }).length;
  const reasonError = errors.reason?.message;

  function close() {
    reset();
    onOpenChange(false);
  }

  async function onSubmit(values: BanUserValues) {
    const result = await serviceModeAction.run(banUserCommand, values);
    if (result === null) {
      return;
    }
    if (result.success) {
      toast.success(t("toast-suspended"));
      close();
      rowMayLeave(user.id, "menu");
      router.refresh();
    } else {
      toast.error(result.error ?? t("toast-action-error"));
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      >
        <DialogContent>
          <form onSubmit={handleSubmit(onSubmit)}>
            <DialogHeader>
              <DialogTitle>
                {t("dialog-suspend-title", { name: user.name })}
              </DialogTitle>
              <DialogDescription>
                {t("dialog-suspend-description")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <FormField>
                <FormLabel htmlFor="suspend-reason" required>
                  {t("suspend-reason-label")}
                </FormLabel>
                <Textarea
                  id="suspend-reason"
                  aria-invalid={!!reasonError}
                  aria-describedby="suspend-reason-help"
                  {...register("reason")}
                />
                <div className="flex justify-between gap-2">
                  <FormHint id="suspend-reason-help">
                    {t("suspend-reason-help")}
                  </FormHint>
                  <span className="text-xs text-muted-foreground">
                    {reasonLength}/{REASON_MAX_LENGTH}
                  </span>
                </div>
                {reasonError && isUsersErrorCode(reasonError) && (
                  <FormError>
                    {t(`errors.${reasonError.slice(USERS_PREFIX.length)}`)}
                  </FormError>
                )}
              </FormField>
              <FormField>
                <FormLabel htmlFor="suspend-duration">
                  {t("suspend-duration-label")}
                </FormLabel>
                <Controller
                  control={control}
                  name="duration"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="suspend-duration" className="w-full">
                        <SelectValue>
                          {(value: BanDuration | undefined) =>
                            t(DURATION_LABEL_KEYS[value ?? "indefinite"])
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {BAN_DURATIONS.map((duration) => (
                          <SelectItem
                            key={duration}
                            value={duration}
                            label={t(DURATION_LABEL_KEYS[duration])}
                          >
                            {t(DURATION_LABEL_KEYS[duration])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={close}
                disabled={isSubmitting}
              >
                {tc("cancel")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isSubmitting}
              >
                {t("suspend-submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {serviceModeAction.dialog}
    </>
  );
}
