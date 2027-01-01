import type { StatusChange } from "@/generated/prisma/client";
import type { WorkflowBadge } from "../define-workflow";

export interface TransitionFieldView {
  name: string;
  label: string;
  kind: "text" | "multiline" | "number" | "date" | "choice" | "checkbox";
  required: boolean;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  options?: readonly { value: string; label: string }[];
}

export interface TransitionView {
  name: string;
  to: string;
  label: string;
  reason: "required" | "optional" | null;
  destructive: boolean;
  approval?: { given: number; needed: number; round: string };
  fields?: readonly TransitionFieldView[];
  customForm?: true;
}

export interface StatusView {
  label: string;
  badge: WorkflowBadge;
}

export type StatusHistoryActor =
  | { kind: "user"; name: string }
  | { kind: "deleted" }
  | { kind: "system" }
  | { kind: "external" }
  | { kind: "support" };

export interface StatusHistoryValue {
  label: string;
  text: string;
}

export interface StatusHistoryRow extends Pick<
  StatusChange,
  "id" | "transition" | "fromStatus" | "toStatus" | "reason" | "createdAt"
> {
  actor: StatusHistoryActor;
  support: boolean;
  values?: readonly StatusHistoryValue[];
  imported?: { author: string | null };
}

export interface StatusHistory {
  rows: StatusHistoryRow[];
  limited: boolean;
}
