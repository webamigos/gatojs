"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { useRouter } from "@/i18n/routing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField, FormLabel, FormError } from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { overridable } from "@/shared/lib/modules/overridable";
import { useRoleLabel } from "@/features/organizations/components/use-role-label";
import { defaultInviteRole } from "@/features/organizations/components/role-label";
import { inviteUserCommand } from "../services/commands/invite-user-command";
import {
  inviteUserFormSchema,
  type InviteUserFormValues,
} from "../contracts/invite-user-form.schemas";

type InviteUserFormInput = z.input<typeof inviteUserFormSchema>;

export interface InviteUserDialogProps {
  passwordEnabled?: boolean;
  roles?: string[];
}

const DEFAULT_ROLES: string[] = [ORG_ROLES.ADMIN, ORG_ROLES.MEMBER];

const PASSWORDS_ON_KEYS = {
  description: "dialog-invite-description",
  note: "password-reset-note",
  invited: "toast-invited",
  mailFailed: "toast-invite-mail-failed",
} as const;

const PASSWORDS_OFF_KEYS = {
  description: "dialog-invite-description-passwords-off",
  note: "password-reset-note-passwords-off",
  invited: "toast-invited-passwords-off",
  mailFailed: "toast-invite-mail-failed-passwords-off",
} as const;

export function InviteUserDialogBase({
  passwordEnabled = true,
  roles = DEFAULT_ROLES,
}: InviteUserDialogProps) {
  const textKeys = passwordEnabled ? PASSWORDS_ON_KEYS : PASSWORDS_OFF_KEYS;
  const router = useRouter();
  const t = useTranslations("users");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const serviceModeAction = useServiceModeAction();
  const labelOf = useRoleLabel();

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<InviteUserFormInput, unknown, InviteUserFormValues>({
    resolver: zodResolver(inviteUserFormSchema),
    defaultValues: { name: "", email: "", role: defaultInviteRole(roles) },
  });

  function handleOpenChange(next: boolean) {
    if (!next) {
      reset();
    }
    setOpen(next);
  }

  async function onSubmit(values: InviteUserFormValues) {
    const result = await serviceModeAction.run(inviteUserCommand, values);
    if (result === null) {
      return;
    }
    if (result.success) {
      if (result.warning === "mail-failed") {
        toast.warning(t(textKeys.mailFailed));
      } else {
        toast.success(t(textKeys.invited));
      }
      handleOpenChange(false);
      router.refresh();
    } else {
      toast.error(result.error ?? t("toast-invite-error"));
    }
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus className="mr-2 h-4 w-4" />
        {t("invite-user")}
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent>
          <form onSubmit={handleSubmit(onSubmit)}>
            <DialogHeader>
              <DialogTitle>{t("dialog-invite-title")}</DialogTitle>
              <DialogDescription>{t(textKeys.description)}</DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <FormField>
                <FormLabel htmlFor="invite-user-name" required>
                  {t("name-label")}
                </FormLabel>
                <Input
                  id="invite-user-name"
                  placeholder={t("name-placeholder")}
                  aria-invalid={!!errors.name}
                  {...register("name")}
                />
                {errors.name && (
                  <FormError>
                    {errors.name.type === "too_big"
                      ? t("error-name-too-long")
                      : t("error-name-required")}
                  </FormError>
                )}
              </FormField>

              <FormField>
                <FormLabel htmlFor="invite-user-email" required>
                  {t("email-label")}
                </FormLabel>
                <Input
                  id="invite-user-email"
                  type="email"
                  placeholder={t("email-placeholder")}
                  aria-invalid={!!errors.email}
                  {...register("email")}
                />
                {errors.email && (
                  <FormError>{t("error-invalid-email")}</FormError>
                )}
              </FormField>

              <FormField>
                <FormLabel htmlFor="invite-user-role" required>
                  {t("role-label")}
                </FormLabel>
                <Controller
                  control={control}
                  name="role"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="invite-user-role" className="w-full">
                        <SelectValue>
                          {(value: string | undefined) =>
                            labelOf(value ?? defaultInviteRole(roles))
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {roles.map((role) => (
                          <SelectItem
                            key={role}
                            value={role}
                            label={labelOf(role)}
                          >
                            {labelOf(role)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </FormField>

              <p className="text-xs text-muted-foreground">
                {t(textKeys.note)}
              </p>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isSubmitting}
              >
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? t("submitting") : t("submit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {serviceModeAction.dialog}
    </>
  );
}

export const InviteUserDialog = overridable(
  "users.invite-dialog",
  InviteUserDialogBase,
);
