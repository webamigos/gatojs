import {
  TABLE_DEFAULT_PAGE_SIZE,
  TABLE_PAGE_SIZE_OPTIONS,
} from "@/shared/constants/table-pagination";
import { isId } from "@/shared/lib/ids";
import { readPage, toRecord } from "@/shared/lib/list/list-params";
import type { FollowUpState } from "./follow-up.types";

export const ASSIGNEE_MINE = "mine";
export const ASSIGNEE_EVERYONE = "everyone";
export const ASSIGNEE_NOBODY = "nobody";
export const NO_REASON = "none";

export const FOLLOW_UP_STATES = [
  "overdue",
  "today",
  "later",
] as const satisfies readonly FollowUpState[];

const ASSIGNEE_WORDS = [ASSIGNEE_EVERYONE, ASSIGNEE_NOBODY];

export interface FollowUpListFilters {
  page: number;
  pageSize: (typeof TABLE_PAGE_SIZE_OPTIONS)[number];
  assignee: string;
  reason: string | undefined;
  state: FollowUpState | undefined;
}

function readChoice(
  value: unknown,
  words: readonly string[],
): string | undefined {
  const isChoice =
    typeof value === "string" && (words.includes(value) || isId(value));
  return isChoice ? value : undefined;
}

export function readFollowUpListFilters(input: unknown): FollowUpListFilters {
  const raw = toRecord(input);
  return {
    ...readPage(raw, {
      pageSizes: TABLE_PAGE_SIZE_OPTIONS,
      defaultPageSize: TABLE_DEFAULT_PAGE_SIZE,
    }),
    assignee: readChoice(raw.assignee, ASSIGNEE_WORDS) ?? ASSIGNEE_MINE,
    reason: readChoice(raw.reason, [NO_REASON]),
    state: FOLLOW_UP_STATES.find((state) => state === raw.state),
  };
}
