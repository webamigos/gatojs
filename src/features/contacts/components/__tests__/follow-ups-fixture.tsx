import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  FollowUpChoices,
  FollowUpView,
} from "../../contracts/follow-up.types";
import type { EntryParties } from "../entry-form-values";
import { FollowUpsCard } from "../follow-ups-card";
import {
  ANNA_ID,
  button,
  CHOICES,
  COMPANY_ID,
  inContactsApp,
  JAN_ID,
  MARTA_ID,
  NO_ANSWER_ID,
  page as shownPage,
  PIOTR_ID,
  QUOTE_SENT_ID,
  type Locale,
} from "./contacts-ui-fixture";

export const ABOUT_COMPANY = { companyId: COMPANY_ID };
export const ABOUT_PERSON = { personId: ANNA_ID };

export const LATE: FollowUpView = {
  id: "0190a000-0000-7000-8000-0000000001f1",
  version: "2027-02-20T09:00:00.111Z",
  dueOn: "2027-02-26",
  state: "overdue",
  note: "Ask about the budget",
  reason: { id: QUOTE_SENT_ID, name: "Quote sent" },
  assignee: { id: MARTA_ID, name: "Marta Nowak" },
  company: { id: COMPANY_ID, name: "Northwind Traders" },
  person: { id: ANNA_ID, name: "Anna Zielińska" },
};

export const NOW: FollowUpView = {
  id: "0190a000-0000-7000-8000-0000000001f2",
  version: "2027-02-20T09:00:00.222Z",
  dueOn: "2027-03-01",
  state: "today",
  note: null,
  reason: { id: NO_ANSWER_ID, name: "No answer" },
  assignee: null,
  company: { id: COMPANY_ID, name: "Northwind Traders" },
  person: null,
};

export const LATER: FollowUpView = {
  id: "0190a000-0000-7000-8000-0000000001f3",
  version: "2027-02-20T09:00:00.333Z",
  dueOn: "2027-03-10",
  state: "later",
  note: null,
  reason: null,
  assignee: { id: JAN_ID, name: "Jan Kowalski" },
  company: { id: COMPANY_ID, name: "Northwind Traders" },
  person: { id: PIOTR_ID, name: "Piotr Wójcik" },
};

export const DONE_LATE = "Done: Feb 26, 2027, Quote sent";
export const CHANGE_LATE = "Change: Feb 26, 2027, Quote sent";
export const CANCEL_LATE = "Cancel the follow-up: Feb 26, 2027, Quote sent";

export const STALE = {
  success: false,
  code: "core.record-changed",
  error: "Somebody saved this record first. Your changes are not saved.",
} as const;

interface FollowUpsOptions {
  about?: EntryParties;
  followUps?: FollowUpView[];
  afterRefresh?: FollowUpView[];
  choices?: FollowUpChoices | null;
  canManage?: boolean;
  locale?: Locale;
  serviceMode?: boolean;
  timezone?: string;
}

export function openFollowUps({
  about = ABOUT_COMPANY,
  followUps = [LATE],
  afterRefresh = followUps,
  choices = CHOICES,
  canManage = false,
  ...app
}: FollowUpsOptions = {}) {
  const shown = (rows: FollowUpView[]) =>
    inContactsApp(
      <FollowUpsCard
        about={about}
        followUps={rows}
        choices={choices}
        canManage={canManage}
      />,
      { timezone: "Europe/Warsaw", ...app },
    );
  const { rerender } = render(shown(followUps));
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

export type User = ReturnType<typeof openFollowUps>["user"];

export async function retype(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  if (text !== "") {
    await user.type(field, text);
  }
}

export async function pasteInto(user: User, field: HTMLElement, text: string) {
  await user.click(field);
  await user.paste(text);
}

export async function pick(user: User, field: HTMLElement, option: string) {
  await user.click(field);
  await user.click(await screen.findByRole("option", { name: option }));
}

export async function clearChoice(user: User, field: HTMLElement) {
  const group = field.closest<HTMLElement>('[data-slot="input-group"]');
  if (group === null) {
    throw new Error("the field has no group");
  }
  await user.click(within(group).getByRole("button", { name: "Clear" }));
}

async function findFollowUpDialog(name: string) {
  const dialog = within(await screen.findByRole("dialog", { name }));
  return {
    dialog,
    day: dialog.getByRole("textbox", { name: /^Come back on/ }),
    reason: dialog.getByRole("combobox", { name: /^Reason/ }),
    note: dialog.getByRole("textbox", { name: /^Note/ }),
    assignee: dialog.getByRole("combobox", { name: /^Who does it/ }),
    save: dialog.getByRole("button", { name: "Save" }),
  };
}

export async function openNewFollowUp(options: FollowUpsOptions = {}) {
  const { user } = openFollowUps({ followUps: [], ...options });
  await user.click(button("Add a follow-up"));
  return { user, ...(await findFollowUpDialog("New follow-up")) };
}

export async function openSavedFollowUp(options: FollowUpsOptions = {}) {
  const { user } = openFollowUps(options);
  await user.click(screen.getByRole("button", { name: /^Change: / }));
  return { user, ...(await findFollowUpDialog("Change the follow-up")) };
}

export async function findDoneDialog() {
  const dialog = within(
    await screen.findByRole("dialog", { name: "What happened?" }),
  );
  return {
    dialog,
    kind: dialog.getByRole("combobox", { name: /^Kind/ }),
    text: dialog.getByRole("textbox", { name: /^What happened/ }),
    day: dialog.getByRole("textbox", { name: /^Come back again on/ }),
    note: dialog.getByRole("textbox", { name: /^Note for next time/ }),
    save: dialog.getByRole("button", { name: /^(Done|Save)$/ }),
  };
}

export async function openDone(options: FollowUpsOptions = {}) {
  const { user } = openFollowUps(options);
  await user.click(screen.getByRole("button", { name: /^Done: / }));
  return { user, ...(await findDoneDialog()) };
}
