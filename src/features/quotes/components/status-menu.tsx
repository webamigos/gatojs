"use client";

import { TransitionActions } from "@/features/workflows/components/transition-actions";
import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import type { QuoteDetails } from "../contracts/quote.types";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { TotalsList } from "./totals-list";

interface StatusMenuProps {
  quote: QuoteDetails;
  transitions: readonly TransitionView[];
}

export function StatusMenu({ quote, transitions }: StatusMenuProps) {
  const { number, currency, current } = quote;
  const { id, version, status } = current;
  return (
    <TransitionActions
      action={(input, confirmation) =>
        changeStatusCommand({ ...input, version }, confirmation)
      }
      recordId={id}
      recordLabel={number}
      status={status}
      transitions={transitions}
      summary={<TotalsList totals={current} currency={currency} />}
    />
  );
}
