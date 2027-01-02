import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PaginatedResult } from "@/shared/types/common";
import type { FollowUpListFilters } from "../../contracts/follow-up-list.schemas";
import type {
  FollowUpCounts,
  FollowUpRow,
} from "../../contracts/follow-up.types";
import { FollowUpList } from "../follow-up-list";
import {
  inContactsApp,
  MARTA_ID,
  NO_ANSWER_ID,
  OWNERS,
  page as shownPage,
  QUOTE_SENT_ID,
  type Locale,
} from "./contacts-ui-fixture";
import { LATE, LATER, NOW } from "./follow-ups-fixture";

export const LATE_ROW: FollowUpRow = { ...LATE, phone: "+48 58 555 01 20" };
export const NOW_ROW: FollowUpRow = { ...NOW, phone: null };
export const LATER_ROW: FollowUpRow = { ...LATER, phone: "ask at the desk" };

export const DONE_LATE_ROW =
  "Done: Feb 26, 2027, Northwind Traders, Anna Zielińska";
export const DONE_NOW_ROW = "Done: Mar 1, 2027, Northwind Traders";
export const DONE_LATER_ROW =
  "Done: Mar 10, 2027, Northwind Traders, Piotr Wójcik";

export const COUNTS: FollowUpCounts = {
  states: { overdue: 2, today: 1, later: 4 },
  reasons: [
    { id: NO_ANSWER_ID, name: "No answer", count: 3 },
    { id: QUOTE_SENT_ID, name: "Quote sent", count: 0 },
  ],
  withoutReason: 5,
};

export const MINE: FollowUpListFilters = {
  page: 1,
  pageSize: 50,
  assignee: "mine",
  reason: undefined,
  state: undefined,
};

export function pageOf(
  items: FollowUpRow[],
  page: Partial<PaginatedResult<FollowUpRow>> = {},
): PaginatedResult<FollowUpRow> {
  return {
    items,
    totalItems: items.length,
    totalPages: 1,
    currentPage: 1,
    pageSize: 50,
    ...page,
  };
}

interface ListOptions {
  rows?: FollowUpRow[];
  afterRefresh?: FollowUpRow[];
  result?: Partial<PaginatedResult<FollowUpRow>>;
  filters?: Partial<FollowUpListFilters>;
  canEdit?: boolean;
  locale?: Locale;
  timezone?: string;
  serviceMode?: boolean;
}

export function openList({
  rows = [LATE_ROW],
  afterRefresh = rows,
  result,
  filters,
  canEdit = true,
  ...app
}: ListOptions = {}) {
  const shown = (items: FollowUpRow[]) =>
    inContactsApp(
      <FollowUpList
        result={pageOf(items, result)}
        counts={COUNTS}
        filters={{ ...MINE, ...filters }}
        people={OWNERS}
        userId={MARTA_ID}
        canEdit={canEdit}
      />,
      app,
    );
  const { rerender } = render(shown(rows));
  const load = () => rerender(shown(afterRefresh));
  shownPage.refresh = load;
  return {
    user: userEvent.setup(),
    answerRefreshLater: () => {
      shownPage.refresh = () => undefined;
      return () => act(load);
    },
  };
}

export function buttonsOf(group: string): string[] {
  return within(screen.getByRole("group", { name: group }))
    .getAllByRole("button")
    .map(({ textContent }) => (textContent ?? "").replace(/\s*(\d+)$/, " $1"));
}
