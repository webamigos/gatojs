import type { SelectOption } from "@/shared/lib/options/select-option";

export type FollowUpState = "overdue" | "today" | "later";

interface Named {
  id: string;
  name: string;
}

export interface FollowUpView {
  id: string;
  version: string;
  dueOn: string;
  state: FollowUpState;
  note: string | null;
  reason: Named | null;
  assignee: Named | null;
  company: Named | null;
  person: Named | null;
}

export interface FollowUpReasonRow extends Named {
  isUsed: boolean;
}

export interface FollowUpChoices {
  reasons: readonly SelectOption[];
  people: readonly SelectOption[];
  userId: string;
}

export interface FollowUpRow extends FollowUpView {
  phone: string | null;
}

export interface FollowUpReasonCount extends Named {
  count: number;
}

export interface FollowUpCounts {
  states: Record<FollowUpState, number>;
  reasons: readonly FollowUpReasonCount[];
  withoutReason: number;
}
