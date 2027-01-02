import { screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", async () => (await import("./inquiries-ui-fixture")).sonner);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./inquiries-ui-fixture")).routing,
);
vi.mock(
  "../../services/commands/change-status-command",
  async () =>
    (await import("./inquiries-ui-fixture")).commandFiles.changeStatus,
);

import type { TransitionView } from "@/features/workflows/contracts/status-view.types";
import { answerQuestion } from "@/test/confirm-dialog";
import type { InquiryStatus } from "../../contracts/inquiry-status";
import { StatusMenu } from "../status-menu";
import {
  button,
  choose,
  commands,
  CONFIRMATION,
  open,
  prepareBrowser,
  refresh,
  resetInquiriesUi,
  toast,
  type AppOptions,
  type User,
} from "./inquiries-ui-fixture";
import { INQUIRY } from "./inquiry-data";

const MENU = "Change status: Anna Kowalska";

const START: TransitionView = {
  name: "start",
  to: "in_progress",
  label: "Start",
  reason: null,
  destructive: false,
};

const FINISH: TransitionView = {
  name: "finish",
  to: "done",
  label: "Finish",
  reason: null,
  destructive: false,
  fields: [
    {
      name: "result",
      label: "How it ended",
      kind: "choice",
      required: true,
      options: [
        { value: "quote", label: "Quote" },
        { value: "answered", label: "Answered" },
        { value: "not-for-us", label: "Not for us" },
      ],
    },
  ],
};

const show = (
  transitions: TransitionView[],
  status: InquiryStatus = "new",
  options: AppOptions = {},
) =>
  open(
    <StatusMenu inquiry={{ ...INQUIRY, status }} transitions={transitions} />,
    options,
  );

async function pick(user: User, name: string): Promise<void> {
  await user.click(button(MENU));
  await user.click(await screen.findByRole("menuitem", { name }));
}

beforeAll(prepareBrowser);

beforeEach(resetInquiriesUi);

describe("the menu with the status of an inquiry", () => {
  it("has exactly the changes that the server offers", async () => {
    const user = show([START, FINISH]);

    await user.click(button(MENU));

    await screen.findByRole("menuitem", { name: "Start" });
    expect(
      screen.getAllByRole("menuitem").map(({ textContent }) => textContent),
    ).toEqual(["Start", "Finish"]);
  });

  it("is not there when nothing can be changed", () => {
    show([]);

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("sends the status that the person sees", async () => {
    const user = show([START]);

    await pick(user, "Start");

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(commands.changeStatus).toHaveBeenCalledOnce();
    expect(commands.changeStatus.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000101",
      transition: "start",
      from: "new",
    });
    expect(toast.success.mock.calls).toEqual([["Status changed"]]);
  });

  it("finishes only with a result", async () => {
    const user = show([FINISH], "in_progress");
    await pick(user, "Finish");
    const dialog = await screen.findByRole("dialog", { name: "Finish" });
    const finish = within(dialog).getByRole("button", { name: "Finish" });
    await user.click(finish);
    await waitFor(() =>
      expect(
        within(dialog).getByRole("combobox", { name: /^How it ended/ }),
      ).toBeInvalid(),
    );
    expect(commands.changeStatus).not.toHaveBeenCalled();

    await choose(user, /^How it ended/, "Answered");
    await user.click(finish);

    await waitFor(() => expect(commands.changeStatus).toHaveBeenCalledOnce());
    expect(commands.changeStatus.mock.calls[0]?.[0]).toEqual({
      recordId: "0190a000-0000-7000-8000-000000000101",
      transition: "finish",
      from: "in_progress",
      values: { result: "answered" },
    });
  });

  it("shows the message of a refusal", async () => {
    commands.changeStatus.mockResolvedValueOnce({
      success: false,
      code: "inquiries.result-missing",
      error: "Choose how the inquiry ended",
    });
    const user = show([START]);

    await pick(user, "Start");

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Choose how the inquiry ended"],
      ]),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sends the confirmation of the organization in service mode", async () => {
    const user = show([START], "new", { serviceMode: true });
    await pick(user, "Start");
    expect(commands.changeStatus).not.toHaveBeenCalled();

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(commands.changeStatus).toHaveBeenCalledOnce());
    expect(commands.changeStatus.mock.calls[0]?.[1]).toEqual(CONFIRMATION);
  });
});
