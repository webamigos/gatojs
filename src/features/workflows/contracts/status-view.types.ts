import type { StatusChange } from "@/generated/prisma/client";
import type { WorkflowBadge } from "../define-workflow";

export interface TransitionView {
  name: string;
  to: string;
  label: string;
  reason: "required" | "optional" | null;
  destructive: boolean;
  approval?: { given: number; needed: number; round: string };
}

export interface StatusView {
  label: string;
  badge: WorkflowBadge;
}

export type StatusHistoryActor =
  | { kind: "user"; name: string }
  | { kind: "deleted" }
  | { kind: "system" }
  | { kind: "support" };

export interface StatusHistoryRow extends Pick<
  StatusChange,
  "id" | "transition" | "fromStatus" | "toStatus" | "reason" | "createdAt"
> {
  actor: StatusHistoryActor;
  support: boolean;
}

export interface StatusHistory {
  rows: StatusHistoryRow[];
  limited: boolean;
}
