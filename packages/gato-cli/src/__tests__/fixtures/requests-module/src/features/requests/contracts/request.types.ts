import type {
  StatusView,
  TransitionView,
} from "@/features/workflows/contracts/status-view.types";

export interface RequestRow {
  id: string;
  number: string;
  title: string;
  createdAt: Date;
  status: string;
  statusView: StatusView;
  transitions: TransitionView[];
  archiveReason: string | null;
  openItems: number;
}

export interface CreatedRequest {
  id: string;
  number: string;
}
