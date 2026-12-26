"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface ConfirmQuestion {
  title: string;
  description?: string;
  action: string;
  destructive?: boolean;
}

export interface ConfirmDialog {
  confirm(question: ConfirmQuestion): Promise<boolean>;
  dialog: React.ReactNode;
}

interface PendingQuestion {
  answer: boolean | null;
  resolve(confirmed: boolean): void;
}

export function useConfirmDialog(): ConfirmDialog {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState<ConfirmQuestion | null>(null);
  const pending = useRef<PendingQuestion | null>(null);
  const mounted = useRef(true);

  const settle = useCallback(() => {
    const settled = pending.current;
    pending.current = null;
    settled?.resolve(settled.answer ?? false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      settle();
    };
  }, [settle]);

  // WHY: the caller goes on only after the dialog has closed and given the focus back: it may
  // remove the button that asked, and a click during the closing misses a dialog it opens next.
  useEffect(() => {
    if (question === null) {
      settle();
    }
  }, [question, settle]);

  const confirm = useCallback(
    (next: ConfirmQuestion) => {
      settle();
      if (!mounted.current) {
        return Promise.resolve(false);
      }
      return new Promise<boolean>((resolve) => {
        pending.current = { answer: null, resolve };
        setQuestion(next);
        setOpen(true);
      });
    },
    [settle],
  );

  function answer(confirmed: boolean) {
    if (pending.current) {
      pending.current.answer ??= confirmed;
    }
    setOpen(false);
  }

  function forgetAnsweredQuestion(isOpen: boolean) {
    if (!isOpen && pending.current?.answer != null) {
      setQuestion(null);
    }
  }

  const dialog = (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          answer(false);
        }
      }}
      onOpenChangeComplete={forgetAnsweredQuestion}
    >
      {question !== null && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{question.title}</AlertDialogTitle>
            {question.description !== undefined && (
              <AlertDialogDescription>
                {question.description}
              </AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant={question.destructive ? "destructive" : "default"}
              onClick={() => answer(true)}
            >
              {question.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );

  return { confirm, dialog };
}
