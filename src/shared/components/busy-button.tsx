"use client";

import type { ComponentProps } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/shared/lib/utils";

interface BusyButtonProps extends ComponentProps<typeof Button> {
  busy?: boolean;
  className?: string;
}

// WHY: a natively disabled button loses the focus in browsers, so it stays focusable and
// Base UI ignores clicks, Enter and Space instead.
export function BusyButton({
  busy = false,
  disabled = false,
  className,
  children,
  ...props
}: BusyButtonProps) {
  return (
    <Button
      focusableWhenDisabled
      disabled={busy || disabled}
      className={cn(
        "aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:active:translate-y-0",
        className,
      )}
      {...props}
    >
      {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
      {children}
    </Button>
  );
}
