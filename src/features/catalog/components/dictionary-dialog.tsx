"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BusyButton } from "@/shared/components/busy-button";

interface DictionaryDialogProps {
  title: string;
  isBusy: boolean;
  onClose: () => void;
  onSubmit: () => void;
  serviceModeDialog: ReactNode;
  children: ReactNode;
}

export function DictionaryDialog({
  title,
  isBusy,
  onClose,
  onSubmit,
  serviceModeDialog,
  children,
}: DictionaryDialogProps) {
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
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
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
            <BusyButton type="submit" busy={isBusy}>
              {tc("save")}
            </BusyButton>
          </DialogFooter>
        </form>
        {serviceModeDialog}
      </DialogContent>
    </Dialog>
  );
}
