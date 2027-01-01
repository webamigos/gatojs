import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";

const { removeFlagValuesCommand } = vi.hoisted(() => ({
  removeFlagValuesCommand: vi.fn(),
}));

vi.mock(
  "@/i18n/routing",
  async () => (await import("./flags-ui-fixture")).routing,
);
vi.mock(
  "next/navigation",
  async () => (await import("./flags-ui-fixture")).navigation,
);
vi.mock("sonner", async () => (await import("./flags-ui-fixture")).sonner);
vi.mock("../../services/commands/remove-flag-values-command", () => ({
  removeFlagValuesCommand,
}));

import { RemoveValuesButton } from "../remove-values-button";
import {
  CHANGE_FAILED,
  inFlagsApp,
  ORGANIZATION_ID,
  refresh,
  toastSuccess,
} from "./flags-ui-fixture";

const REMOVE = "Remove saved values";
const QUESTION = "Remove the saved values of projects.old-export?";

function show(options: Parameters<typeof inFlagsApp>[1] = {}) {
  return render(
    inFlagsApp(<RemoveValuesButton flagKey="projects.old-export" />, options),
  );
}

async function press() {
  await userEvent.setup().click(screen.getByRole("button", { name: REMOVE }));
}

beforeEach(() => {
  removeFlagValuesCommand
    .mockReset()
    .mockResolvedValue({ success: true, data: { key: "projects.old-export" } });
});

describe("the button that removes saved values", () => {
  it("asks first, with the name of the flag and what is lost", async () => {
    show();

    await press();

    expect(await findQuestion(QUESTION)).toHaveAccessibleDescription(
      "It removes the value of the app and of every organization. You cannot undo it.",
    );
    expect(removeFlagValuesCommand).not.toHaveBeenCalled();
  });

  it("removes nothing after Cancel", async () => {
    show();

    await press();
    await answerQuestion(QUESTION, "Cancel");

    expect(removeFlagValuesCommand).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("removes the values of this flag after a yes, then the page is loaded again", async () => {
    show();

    await press();
    await answerQuestion(QUESTION, REMOVE);

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(toastSuccess).toHaveBeenCalledWith("Saved");
    expect(removeFlagValuesCommand.mock.calls).toEqual([
      [{ key: "projects.old-export" }],
    ]);
  });

  it("shows the error of the command and can be used again", async () => {
    removeFlagValuesCommand.mockResolvedValue(CHANGE_FAILED);
    show();

    await press();
    await answerQuestion(QUESTION, REMOVE);

    expect(await screen.findByText("The flag was not changed")).toBeVisible();
    expect(refresh).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: REMOVE })).toBeEnabled();
  });

  it("asks in Polish on a Polish page", async () => {
    show({ locale: "pl" });

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Usuń zapisane wartości" }));

    expect(
      await findQuestion("Usunąć zapisane wartości flagi projects.old-export?"),
    ).toBeVisible();
  });
});

describe("in service mode", () => {
  it("Cancel in the second question removes nothing", async () => {
    show({ serviceMode: true });

    await press();
    await answerQuestion(QUESTION, REMOVE);
    await answerQuestion("Service mode", "Cancel");

    expect(removeFlagValuesCommand).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sends the confirmation of the active organization", async () => {
    show({ serviceMode: true });

    await press();
    await answerQuestion(QUESTION, REMOVE);
    await answerQuestion("Service mode", "Change");

    await waitFor(() =>
      expect(removeFlagValuesCommand.mock.calls).toEqual([
        [
          { key: "projects.old-export" },
          { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
        ],
      ]),
    );
  });
});
