import type { StatusView } from "./status-view.types";

export interface WaitingRecord {
  workflow: string;
  recordId: string;
  status: string;
  since: Date;
  label: string;
  href: string;
  progress: { given: number; needed: number } | null;
}

export interface WaitingRow extends Pick<
  WaitingRecord,
  "workflow" | "recordId" | "label" | "href" | "since"
> {
  kind: string;
  statusView: StatusView;
  approvalNote: string | null;
}

export interface WaitingRows {
  rows: WaitingRow[];
  limited: boolean;
  incomplete: boolean;
}
