"use client";

import type { RefObject } from "react";
import { Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface SecretDialogProps {
  secret: string | null;
  onClose: () => void;
  returnFocusTo: RefObject<HTMLElement | null>;
}

export function SecretDialog({
  secret,
  onClose,
  returnFocusTo,
}: SecretDialogProps) {
  const t = useTranslations("webhooks");

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("secret-copied"));
    } catch {
      toast.error(t("secret-copy-failed"));
    }
  }

  return (
    <Dialog
      open={secret !== null}
      onOpenChange={(open) => !open && onClose()}
      disablePointerDismissal
    >
      <DialogContent finalFocus={returnFocusTo}>
        <DialogHeader>
          <DialogTitle>{t("secret-title")}</DialogTitle>
          <DialogDescription>{t("secret-once")}</DialogDescription>
        </DialogHeader>
        {secret !== null && (
          <div className="space-y-3">
            <div className="rounded-md bg-muted p-3 font-mono text-sm break-all select-all">
              {secret}
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => copy(secret)}
            >
              <Copy aria-hidden="true" />
              {t("secret-copy")}
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button onClick={onClose}>{t("secret-close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
