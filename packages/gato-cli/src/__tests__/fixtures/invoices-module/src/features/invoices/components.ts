import { defineComponentHandle } from "@/shared/lib/modules/component-overrides";
import type { InvoicesSummaryCardProps } from "./components/invoices-summary-card";

declare module "@/shared/lib/modules/component-overrides" {
  interface ComponentHandleMap {
    "invoices.summary-card": InvoicesSummaryCardProps;
  }
}

export const componentHandles = [
  defineComponentHandle("invoices.summary-card"),
];
