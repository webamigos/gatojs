import type { FollowUpState } from "../contracts/follow-up.types";

export const FOLLOW_UP_BADGES = {
  overdue: "destructive",
  today: "default",
  later: null,
} as const satisfies Record<FollowUpState, string | null>;
