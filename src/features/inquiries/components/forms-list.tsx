"use client";

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card, CardContent } from "@/components/ui/card";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import {
  useConfirmDialog,
  type ConfirmQuestion,
} from "@/shared/components/use-confirm-dialog";
import type { InquiryFormRow } from "../contracts/form.types";
import { changeFormAddressCommand } from "../services/commands/change-form-address-command";
import { closeFormCommand } from "../services/commands/close-form-command";
import { openFormCommand } from "../services/commands/open-form-command";
import { FormAddress } from "./form-address";
import { useInquiriesAction } from "./use-inquiries-action";

export function FormsList({ forms }: { forms: readonly InquiryFormRow[] }) {
  const t = useTranslations("inquiries");
  const router = useRouter();
  const { send, isBusy, dialog } = useInquiriesAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  async function change(
    command: typeof closeFormCommand,
    id: string,
    done: string,
    question?: ConfirmQuestion,
  ): Promise<void> {
    if (question === undefined || (await confirm(question))) {
      await send(command, { id }, () => {
        toast.success(done);
        router.refresh();
      });
    }
  }

  if (forms.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("forms-empty")}</p>;
  }
  return (
    <>
      <ul className="space-y-4" aria-label={t("forms-title")}>
        {forms.map(({ id, title, url, isOpen }) => (
          <li key={id}>
            <Card>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-medium wrap-anywhere">{title}</h2>
                  <Badge variant={isOpen ? "default" : "outline"}>
                    {isOpen ? t("form-is-open") : t("form-is-closed")}
                  </Badge>
                </div>
                <FormAddress title={title} url={url} />
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/inquiries/forms/${id}`}
                    aria-label={t("action-of", { action: t("change"), title })}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    {t("change")}
                  </Link>
                  <BusyButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    aria-label={t("action-of", {
                      action: t("change-address"),
                      title,
                    })}
                    onClick={() =>
                      void change(
                        changeFormAddressCommand,
                        id,
                        t("address-changed"),
                        {
                          title: t("change-address-title", { title }),
                          description: t("change-address-description"),
                          action: t("change-address"),
                          destructive: true,
                        },
                      )
                    }
                  >
                    {t("change-address")}
                  </BusyButton>
                  <BusyButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    aria-label={t("action-of", {
                      action: isOpen ? t("close") : t("open"),
                      title,
                    })}
                    onClick={() =>
                      void (isOpen
                        ? change(closeFormCommand, id, t("form-closed-done"))
                        : change(openFormCommand, id, t("form-opened-done")))
                    }
                  >
                    {isOpen ? t("close") : t("open")}
                  </BusyButton>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      {confirmDialog}
      {dialog}
    </>
  );
}
