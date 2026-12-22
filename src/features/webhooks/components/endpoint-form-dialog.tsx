"use client";

import type { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/shared/lib/utils";
import { DIMMED_BY_NESTED_DIALOG } from "./nested-dialog";

interface EndpointFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  locked: boolean;
  children: ReactNode;
}

export function EndpointFormDialog({
  open,
  onOpenChange,
  title,
  locked,
  children,
}: EndpointFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !locked && onOpenChange(next)}>
      <DialogContent
        className={cn(
          "flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg",
          DIMMED_BY_NESTED_DIALOG,
        )}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
