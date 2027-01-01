"use client";

import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BusyButton } from "@/shared/components/busy-button";

interface ContactsDialogProps {
  title: string;
  description?: string;
  action?: string;
  destructive?: boolean;
  isBusy: boolean;
  onClose: () => void;
  onSubmit: () => void;
  serviceModeDialog: ReactNode;
  children: ReactNode;
}

export function ContactsDialog({
  title,
  description,
  action,
  destructive = false,
  isBusy,
  onClose,
  onSubmit,
  serviceModeDialog,
  children,
}: ContactsDialogProps) {
  const tc = useTranslations("common");
  return (
    <Dialog open onOpenChange={(open) => !open && !isBusy && onClose()}>
      <DialogContent>
        <form
          method="post"
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            flushSync(onSubmit);
            form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && (
              <DialogDescription>{description}</DialogDescription>
            )}
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={onClose}
            >
              {tc("cancel")}
            </Button>
            <BusyButton
              type="submit"
              variant={destructive ? "destructive" : "default"}
              busy={isBusy}
            >
              {action ?? tc("save")}
            </BusyButton>
          </DialogFooter>
        </form>
        {serviceModeDialog}
      </DialogContent>
    </Dialog>
  );
}
