"use client";

import type { ReactNode } from "react";
import type { DevtoolsTabProps } from "@/features/devtools/contracts/devtools-tabs";

export default function PartnerDevtoolsTab({
  entries,
}: DevtoolsTabProps): ReactNode {
  return <p data-entries={entries.length}>Partners</p>;
}
