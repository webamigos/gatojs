import type {
  StatusView,
  TransitionView,
} from "@/features/workflows/contracts/status-view.types";

export interface RequestRow {
  id: string;
  number: string;
  title: string;
  amount: number;
  createdAt: Date;
  status: string;
  statusView: StatusView;
  approvalNote?: string;
  transitions: TransitionView[];
  archiveReason: string | null;
  openItems: number;
}

export interface CreatedRequest {
  id: string;
  number: string;
}
