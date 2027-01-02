"use client";

import { TransitionActions } from "@/features/workflows/components/transition-actions";
import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import type { InquiryDetails } from "../contracts/inquiry.types";
import { changeStatusCommand } from "../services/commands/change-status-command";

interface StatusMenuProps {
  inquiry: Pick<InquiryDetails, "id" | "sender" | "status">;
  transitions: readonly TransitionView[];
}

export function StatusMenu({ inquiry, transitions }: StatusMenuProps) {
  const { id, sender, status } = inquiry;
  return (
    <TransitionActions
      action={changeStatusCommand}
      recordId={id}
      recordLabel={sender ?? undefined}
      status={status}
      transitions={transitions}
    />
  );
}
