import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EntryPage, EntryView } from "../../contracts/entry.types";
import type { FollowUpChoices } from "../../contracts/follow-up.types";
import { ContactHistory } from "../contact-history";
import type { EntryParties } from "../entry-form-values";
import {
  ANNA_ID,
  CHOICES,
  COMPANY_ID,
  inContactsApp,
  page as shownPage,
  type Locale,
} from "./contacts-ui-fixture";

export const ABOUT_COMPANY = { companyId: COMPANY_ID };
export const ABOUT_PERSON = { personId: ANNA_ID };

export const ENTRY: EntryView = {
  id: "0190a000-0000-7000-8000-0000000000f1",
  version: "2027-03-01T09:00:00.000Z",
  kind: "call",
  text: "Asked for a quote",
  occurredAt: "2027-03-01T03:30:15.250Z",
  authorName: "Marek Lis",
  canChange: true,
  company: { id: COMPANY_ID, name: "Northwind Traders" },
  person: { id: ANNA_ID, name: "Anna Zielińska" },
};

export const SECOND: EntryView = {
  ...ENTRY,
  id: "0190a000-0000-7000-8000-0000000000f2",
  kind: "note",
  text: "Second entry",
  occurredAt: "2027-02-20T12:00:00.000Z",
  person: null,
};

export const THIRD: EntryView = {
  ...SECOND,
  id: "0190a000-0000-7000-8000-0000000000f3",
  text: "Third entry",
  occurredAt: "2027-02-19T12:00:00.000Z",
};

export const CURSOR =
  "2027-02-20T12:00:00.000Z_0190a000-0000-7000-8000-0000000000f2";

export const onePage = (...entries: EntryView[]): EntryPage => ({
  entries,
  nextCursor: null,
});

interface HistoryOptions {
  about?: EntryParties;
  page?: EntryPage;
  afterRefresh?: EntryPage;
  choices?: FollowUpChoices | null;
  locale?: Locale;
  serviceMode?: boolean;
  timezone?: string;
}

export function openHistory({
  about = ABOUT_COMPANY,
  page = onePage(ENTRY),
  afterRefresh = page,
  choices = CHOICES,
  ...app
}: HistoryOptions = {}) {
  const shown = (entries: EntryPage) =>
    inContactsApp(
      <ContactHistory about={about} page={entries} choices={choices} />,
      app,
    );
  const { rerender } = render(shown(page));
  shownPage.refresh = () => rerender(shown(afterRefresh));
  return userEvent.setup();
}

export type User = ReturnType<typeof openHistory>;

export function history(name = "History of contact") {
  return within(screen.getByRole("region", { name }));
}

export function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest("li");
  if (row === null) {
    throw new Error(`no row with the text ${text}`);
  }
  return row;
}

export function shownTexts(): string[] {
  return ["Asked for a quote", "Second entry", "Third entry"].flatMap((text) =>
    screen.queryAllByText(text).map(() => text),
  );
}

export async function openEntry(user: User, text: string, action: RegExp) {
  await user.click(within(rowOf(text)).getByRole("button", { name: action }));
}
