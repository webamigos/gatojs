import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => ({
  toast: (await import("./quotes-ui-fixture")).toast,
}));
vi.mock(
  "@/i18n/routing",
  async () => (await import("./quotes-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/change-status-command",
  async () => (await import("./quotes-ui-fixture")).commandFiles.changeStatus,
);

import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import type { QuoteDetails } from "../../contracts/quote.types";
import type { QuoteStatus } from "../../contracts/quote-status";
import { StatusMenu } from "../status-menu";
import { DRAFT } from "./quote-data";
import {
  answerLater,
  button,
  CHANGED,
  CHANGED_TEXT,
  commands,
  CONNECTION_TEXT,
  NEW_VERSION,
  OLD_VERSION,
  openWithRefresh,
  prepareBrowser,
  refresh,
  resetQuotesUi,
  textbox,
  toast,
  type AppOptions,
  type User,
} from "./quotes-ui-fixture";

const VERSION_ID = "0190a000-0000-7000-8000-000000000101";
const ROUND = "a".repeat(64);
const MENU = /^Change status/;

const plain = (name: string, to: string, label: string): TransitionView => ({
  name,
  to,
  label,
  reason: null,
  destructive: false,
});

const CONFIRM = plain("confirm", "approved", "Confirm");
const SUBMIT = plain("submit", "pending_approval", "Send for approval");
const APPROVE: TransitionView = {
  ...plain("approve", "approved", "Approve"),
  approval: { given: 0, needed: 1, round: ROUND },
};
const RETURN: TransitionView = {
  ...plain("return", "draft", "Return to the author"),
  reason: "required",
};

let shown: QuoteDetails;

function inStatus(status: QuoteStatus, version = OLD_VERSION): QuoteDetails {
  return { ...DRAFT, current: { ...DRAFT.current, status, version } };
}

function openMenu(
  transitions: TransitionView[],
  quote: QuoteDetails = inStatus("draft"),
  options: AppOptions = {},
): User {
  shown = quote;
  return openWithRefresh(
    () => <StatusMenu quote={shown} transitions={transitions} />,
    options,
  );
}

async function choose(user: User, name: string): Promise<void> {
  await user.click(button(MENU));
  await user.click(await screen.findByRole("menuitem", { name }));
}

function refusal(code: string, error: string) {
  return { success: false, code, error };
}

beforeAll(prepareBrowser);

beforeEach(resetQuotesUi);

describe("the menu with the status of a quote", () => {
  it("has exactly the changes that the server offers", async () => {
    const user = openMenu([APPROVE, RETURN], inStatus("pending_approval"));

    await user.click(button(MENU));

    await screen.findByRole("menuitem", { name: "Approve" });
    expect(
      screen.getAllByRole("menuitem").map(({ textContent }) => textContent),
    ).toEqual(["Approve", "Return to the author"]);
  });

  it("is not there when nothing can be changed", () => {
    openMenu([], inStatus("sent"));

    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    [CONFIRM, "confirm"],
    [SUBMIT, "submit"],
  ])(
    "sends the version that the person sees: $name",
    async (transition, name) => {
      const user = openMenu([transition]);

      await choose(user, transition.label);

      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(commands.changeStatus).toHaveBeenCalledOnce();
      expect(commands.changeStatus.mock.calls[0]?.[0]).toEqual({
        recordId: VERSION_ID,
        transition: name,
        from: "draft",
        version: "2027-03-01T10:00:00.123Z",
      });
      expect(toast.success.mock.calls).toEqual([["Status changed"]]);
      expect(toast.error).not.toHaveBeenCalled();
    },
  );

  it("is in the language of the page", async () => {
    openMenu([CONFIRM], inStatus("draft"), { locale: "pl" });

    expect(button(/^Zmień status/)).toBeEnabled();
  });
});

describe("an approval from the menu", () => {
  it("shows the amounts first, and sends the round that was shown", async () => {
    const user = openMenu([APPROVE], inStatus("pending_approval"));
    await choose(user, "Approve");

    const dialog = await screen.findByRole("dialog", { name: "Approve" });
    for (const amount of ["€200.00", "€41.40", "€1.60", "€243.00"]) {
      expect(dialog).toHaveTextContent(amount);
    }
    expect(commands.changeStatus).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Approve" }));

    await waitFor(() => expect(commands.changeStatus).toHaveBeenCalledOnce());
    expect(commands.changeStatus.mock.calls[0]?.[0]).toEqual({
      recordId: VERSION_ID,
      transition: "approve",
      from: "pending_approval",
      version: "2027-03-01T10:00:00.123Z",
      round: ROUND,
    });
  });

  it("is not sent after the person goes back", async () => {
    const user = openMenu([APPROVE], inStatus("pending_approval"));
    await choose(user, "Approve");
    await user.click(await screen.findByRole("button", { name: "Go back" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(commands.changeStatus).not.toHaveBeenCalled();
  });
});

describe("a return to the author from the menu", () => {
  it("needs a reason, and sends it", async () => {
    const user = openMenu([RETURN], inStatus("pending_approval"));
    await choose(user, "Return to the author");
    const dialog = await screen.findByRole("dialog");
    const send = within(dialog).getByRole("button", {
      name: "Return to the author",
    });

    await user.click(send);
    expect(await within(dialog).findByText("Enter a reason")).toBeVisible();
    expect(commands.changeStatus).not.toHaveBeenCalled();

    await user.type(textbox(/^Reason/), "Lower the discount");
    await user.click(send);

    await waitFor(() => expect(commands.changeStatus).toHaveBeenCalledOnce());
    expect(commands.changeStatus.mock.calls[0]?.[0]).toMatchObject({
      transition: "return",
      reason: "Lower the discount",
    });
  });
});

describe("a change of the status that is refused", () => {
  it.each([
    refusal("quotes.approval-needed", "This quote needs an approval"),
    refusal(
      "quotes.approval-not-needed",
      "This quote does not need an approval",
    ),
    refusal("quotes.own-approval", "You cannot approve your own quote"),
    refusal("quotes.not-author", "Only the author of the quote can do this"),
    refusal(
      "quotes.prices-changed",
      "Prices have changed since you saved. Check the amounts",
    ),
    refusal("core.denied", "You do not have permission"),
    refusal(
      "workflows.status-changed",
      "The status has changed in the meantime. Check it and try again",
    ),
    CHANGED,
  ])("says why, and loads the page again: $code", async (answer) => {
    commands.changeStatus.mockResolvedValueOnce(answer);
    const user = openMenu([CONFIRM]);

    await choose(user, "Confirm");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[answer.error]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });

  it("because of new prices can be tried again with the version that came back", async () => {
    commands.changeStatus.mockImplementationOnce(async () => {
      shown = inStatus("draft", NEW_VERSION);
      return refusal(
        "quotes.prices-changed",
        "Prices have changed since you saved. Check the amounts",
      );
    });
    const user = openMenu([CONFIRM]);
    await choose(user, "Confirm");
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    await waitFor(() => expect(button(MENU)).toBeEnabled());

    await choose(user, "Confirm");

    await waitFor(() => expect(commands.changeStatus).toHaveBeenCalledTimes(2));
    expect(commands.changeStatus.mock.calls[1]?.[0]).toMatchObject({
      version: "2027-03-01T10:05:00.000Z",
    });
  });

  it("because the page is out of date is explained also in the question about the approval", async () => {
    commands.changeStatus.mockResolvedValueOnce(CHANGED);
    const user = openMenu([APPROVE], inStatus("pending_approval"));
    await choose(user, "Approve");
    const dialog = await screen.findByRole("dialog");

    await user.click(within(dialog).getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CHANGED_TEXT]]),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });
});

describe("a change of the status that does not reach the server", () => {
  it("says that the connection was lost, and can be tried again", async () => {
    commands.changeStatus.mockRejectedValueOnce(new Error("offline"));
    const user = openMenu([CONFIRM]);

    await choose(user, "Confirm");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([[CONNECTION_TEXT]]),
    );
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(button(MENU)).toBeEnabled());
    await choose(user, "Confirm");
    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  });

  it("is not sent in service mode after “Cancel”, and has the confirmation after “Change”", async () => {
    const user = openMenu([CONFIRM], inStatus("draft"), { serviceMode: true });
    await choose(user, "Confirm");
    await answerQuestion("Service mode", "Cancel");
    expect(commands.changeStatus).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();

    await waitFor(() => expect(button(MENU)).toBeEnabled());
    await choose(user, "Confirm");
    await findQuestion("Service mode");
    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.changeStatus).toHaveBeenCalledOnce());
    expect(commands.changeStatus.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });
});

describe("the menu while a change is saved", () => {
  it("is locked until the answer comes", async () => {
    const answer = answerLater(commands.changeStatus);
    const user = openMenu([CONFIRM]);
    await choose(user, "Confirm");

    await waitFor(() => expect(button(MENU)).toBeDisabled());
    await user.click(button(MENU));
    expect(commands.changeStatus).toHaveBeenCalledOnce();

    await answer(refusal("core.denied", "You do not have permission"));
    await waitFor(() => expect(button(MENU)).toBeEnabled());
  });

  it("sends an approval once after a double click", async () => {
    const answer = answerLater(commands.changeStatus);
    const user = openMenu([APPROVE], inStatus("pending_approval"));
    await choose(user, "Approve");
    const dialog = await screen.findByRole("dialog");

    await user.dblClick(
      within(dialog).getByRole("button", { name: "Approve" }),
    );

    expect(commands.changeStatus).toHaveBeenCalledOnce();
    await answer({ success: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
