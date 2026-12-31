import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerQuestion } from "@/test/confirm-dialog";

const { setAppValueCommand } = vi.hoisted(() => ({
  setAppValueCommand: vi.fn(),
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
vi.mock("../../services/commands/set-app-value-command", () => ({
  setAppValueCommand,
}));

import type { AppStateChoice } from "../../services/queries/flags-overview-query";
import { FlagStateForm } from "../flag-state-form";
import {
  CHANGE_FAILED,
  inFlagsApp,
  ORGANIZATION_ID,
  refresh,
  toastSuccess,
} from "./flags-ui-fixture";

interface FlagFields {
  state?: AppStateChoice;
  note?: string | null;
  default?: boolean;
}

const NOTE_REQUIRED = "Give a reason for turning it off for everybody";
const OFF = "Off for everybody";
const TURN_OFF = "Turn off for everybody";

function show(
  flag: FlagFields = {},
  options: Parameters<typeof inFlagsApp>[1] = {},
) {
  return render(
    inFlagsApp(
      <FlagStateForm
        flag={{
          key: "projects.ai-summary",
          state: "default",
          note: null,
          default: false,
          ...flag,
        }}
      />,
      options,
    ),
  );
}

const radio = (name: string) => screen.getByRole("radio", { name });
const reason = () => screen.getByRole("textbox", { name: "Reason" });
const button = (name: string) => screen.getByRole("button", { name });
const sentInput = () => setAppValueCommand.mock.calls[0]?.[0];

beforeEach(() => {
  setAppValueCommand
    .mockReset()
    .mockResolvedValue({ success: true, data: { key: "projects.ai-summary" } });
});

describe("the state for the whole app", () => {
  it("is a named group of three radio buttons with the saved one chosen", () => {
    show();

    expect(
      screen.getByRole("radiogroup", { name: "State for the whole app" }),
    ).toBeVisible();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(radio("Default: off")).toBeChecked();
    expect(radio("On for everybody")).not.toBeChecked();
    expect(radio(OFF)).not.toBeChecked();
  });

  it("names the default of a flag that is on by default", () => {
    show({ default: true });

    expect(radio("Default: on")).toBeChecked();
    expect(screen.queryByRole("radio", { name: "Default: off" })).toBeNull();
  });

  it("starts from the saved state and the saved reason", () => {
    show({ state: "off-for-everybody", note: "costs too much" });

    expect(radio(OFF)).toBeChecked();
    expect(reason()).toHaveValue("costs too much");
    expect(button(TURN_OFF)).toBeVisible();
  });

  it("is changed with the keyboard", async () => {
    const user = userEvent.setup();
    show();

    await user.tab();
    expect(radio("Default: off")).toHaveFocus();
    await user.keyboard("{ArrowDown}");

    await waitFor(() => expect(radio("On for everybody")).toBeChecked());
    expect(radio("Default: off")).not.toBeChecked();
  });

  it("speaks Polish on a Polish page", () => {
    show({}, { locale: "pl" });

    expect(
      screen.getByRole("radiogroup", { name: "Stan dla całej aplikacji" }),
    ).toBeVisible();
    expect(radio("Domyślnie wyłączona")).toBeChecked();
    expect(screen.getByRole("textbox", { name: "Powód" })).toBeVisible();
    expect(button("Zapisz")).toBeVisible();
  });
});

describe("turning a flag on for everybody", () => {
  it("is saved without a reason, then the page is loaded again", async () => {
    const user = userEvent.setup();
    show();

    await user.click(radio("On for everybody"));
    expect(
      screen.getByText("An organization with the value Off stays off"),
    ).toBeVisible();
    await user.click(button("Save"));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Saved"));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(setAppValueCommand).toHaveBeenCalledTimes(1);
    expect(setAppValueCommand.mock.calls[0]).toHaveLength(1);
    expect(sentInput()).toMatchObject({
      key: "projects.ai-summary",
      state: "on",
    });
    expect(sentInput().note || undefined).toBeUndefined();
  });

  it("sends a reason when there is one", async () => {
    const user = userEvent.setup();
    show();

    await user.click(radio("On for everybody"));
    await user.type(reason(), "the pilot is over");
    await user.click(button("Save"));

    await waitFor(() => expect(setAppValueCommand).toHaveBeenCalledTimes(1));
    expect(sentInput()).toEqual({
      key: "projects.ai-summary",
      state: "on",
      note: "the pilot is over",
    });
  });
});

describe("going back to the default", () => {
  it("sends the state default", async () => {
    const user = userEvent.setup();
    show({ state: "on" });

    await user.click(radio("Default: off"));
    await user.click(button("Save"));

    await waitFor(() => expect(setAppValueCommand).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({
      key: "projects.ai-summary",
      state: "default",
    });
  });
});

describe("the reason of the default", () => {
  it("cannot be written, and none is sent", async () => {
    const user = userEvent.setup();
    show({ state: "on", note: "the pilot is over" });
    expect(reason()).toBeEnabled();

    await user.click(radio("Default: off"));
    expect(reason()).toBeDisabled();
    await user.click(button("Save"));

    await waitFor(() =>
      expect(setAppValueCommand.mock.calls).toEqual([
        [{ key: "projects.ai-summary", state: "default" }],
      ]),
    );
  });
});

describe("turning a flag off for everybody", () => {
  it("has a red button of its own instead of Save", async () => {
    const user = userEvent.setup();
    show();
    expect(screen.queryByRole("button", { name: TURN_OFF })).toBeNull();

    await user.click(radio(OFF));

    expect(button(TURN_OFF)).toHaveClass("bg-destructive");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it.each([
    ["no reason", ""],
    ["a reason of spaces", "   "],
  ])("with %s sends nothing and tells it at the field", async (_name, text) => {
    const user = userEvent.setup();
    show();

    await user.click(radio(OFF));
    if (text !== "") {
      await user.type(reason(), text);
    }
    await user.click(button(TURN_OFF));

    expect(await screen.findByText(NOTE_REQUIRED)).toBeVisible();
    expect(reason()).toHaveAccessibleDescription(
      expect.stringContaining(NOTE_REQUIRED),
    );
    expect(reason()).toBeInvalid();
    expect(radio(OFF)).toBeChecked();
    expect(setAppValueCommand).not.toHaveBeenCalled();
  });

  it("does not ask for a reason before the button is used", async () => {
    const user = userEvent.setup();
    show();

    await user.click(radio(OFF));

    expect(screen.queryByText(NOTE_REQUIRED)).toBeNull();
    expect(reason()).not.toBeInvalid();
  });

  it("sends the reason", async () => {
    const user = userEvent.setup();
    show();

    await user.click(radio(OFF));
    await user.type(reason(), "costs too much");
    await user.click(button(TURN_OFF));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Saved"));
    expect(setAppValueCommand.mock.calls).toEqual([
      [
        {
          key: "projects.ai-summary",
          state: "off-for-everybody",
          note: "costs too much",
        },
      ],
    ]);
  });

  it("stops asking for a reason after another state is chosen", async () => {
    const user = userEvent.setup();
    show();
    await user.click(radio(OFF));
    await user.click(button(TURN_OFF));
    await screen.findByText(NOTE_REQUIRED);

    await user.click(radio("On for everybody"));
    expect(screen.queryByText(NOTE_REQUIRED)).toBeNull();
    await user.click(button("Save"));

    await waitFor(() => expect(setAppValueCommand).toHaveBeenCalledTimes(1));
    expect(sentInput()).toMatchObject({ state: "on" });
  });
});

describe("a change that is not saved", () => {
  it("shows the error of the command and keeps the chosen state and the reason", async () => {
    const user = userEvent.setup();
    setAppValueCommand.mockResolvedValue(CHANGE_FAILED);
    show();

    await user.click(radio(OFF));
    await user.type(reason(), "costs too much");
    await user.click(button(TURN_OFF));

    expect(await screen.findByText("The flag was not changed")).toBeVisible();
    expect(radio(OFF)).toBeChecked();
    expect(reason()).toHaveValue("costs too much");
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("can be sent again, and the old error goes away", async () => {
    const user = userEvent.setup();
    setAppValueCommand.mockResolvedValueOnce(CHANGE_FAILED);
    show();
    await user.click(radio("On for everybody"));
    await user.click(button("Save"));
    await screen.findByText("The flag was not changed");

    await user.click(button("Save"));

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("Saved"));
    expect(screen.queryByText("The flag was not changed")).toBeNull();
  });

  it("is sent once for two clicks", async () => {
    const user = userEvent.setup();
    setAppValueCommand.mockReturnValue(new Promise(() => {}));
    show();
    await user.click(radio("On for everybody"));

    await user.dblClick(button("Save"));

    expect(setAppValueCommand).toHaveBeenCalledTimes(1);
  });
});

describe("in service mode", () => {
  it("Cancel sends nothing and keeps the values of the form", async () => {
    const user = userEvent.setup();
    show({}, { serviceMode: true });
    await user.click(radio(OFF));
    await user.type(reason(), "costs too much");
    await user.click(button(TURN_OFF));

    await answerQuestion("Service mode", "Cancel");

    expect(setAppValueCommand).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(radio(OFF)).toBeChecked();
    expect(reason()).toHaveValue("costs too much");
    expect(button(TURN_OFF)).toBeEnabled();
  });

  it("sends the confirmation of the active organization", async () => {
    const user = userEvent.setup();
    show({}, { serviceMode: true });
    await user.click(radio("On for everybody"));
    await user.click(button("Save"));

    await answerQuestion("Service mode", "Change");

    await waitFor(() => expect(setAppValueCommand).toHaveBeenCalledTimes(1));
    expect(setAppValueCommand.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: ORGANIZATION_ID,
    });
  });
});
