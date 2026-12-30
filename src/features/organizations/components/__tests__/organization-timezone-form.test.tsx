import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/en.json";
import type { TimezoneOption } from "../../contracts/timezone-options";

const { mockCommand, mockRefresh, mockToastSuccess, mockToastError } =
  vi.hoisted(() => ({
    mockCommand: vi.fn(),
    mockRefresh: vi.fn(),
    mockToastSuccess: vi.fn(),
    mockToastError: vi.fn(),
  }));

vi.mock("../../services/commands/update-timezone-command", () => ({
  updateOrganizationTimezoneCommand: mockCommand,
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
}));
vi.mock("sonner", () => ({
  toast: { success: mockToastSuccess, error: mockToastError },
}));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { OrganizationTimezoneForm } from "../organization-timezone-form";

const messages = {
  ...coreMessages,
  organizations: {
    "timezone-label": "Timezone",
    "timezone-description": "Dates of the organization use this zone.",
    "timezone-app-default": "Use the app default ({zone})",
    "timezone-save": "Save zone",
    "timezone-saving": "Saving zone",
    "toast-timezone-saved": "Zone saved",
  },
};

const OPTIONS: TimezoneOption[] = [
  { value: "UTC", offset: "UTC+00:00", label: "(UTC+00:00) UTC" },
  {
    value: "Europe/Warsaw",
    offset: "UTC+01:00",
    label: "(UTC+01:00) Europe/Warsaw",
  },
  {
    value: "America/New_York",
    offset: "UTC-05:00",
    label: "(UTC-05:00) America/New_York",
  },
];

function formTree(
  props: { timezone: string | null; appTimezone: string },
  serviceMode = false,
) {
  return (
    <TestIntlProvider locale="en" messages={messages}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-7"
        organizationName="Acme"
      >
        <OrganizationTimezoneForm {...props} options={OPTIONS} />
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}

function renderForm(...form: Parameters<typeof formTree>) {
  return render(formTree(...form));
}

function zoneField(): HTMLElement {
  return screen.getByRole("combobox");
}

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  optionName: string,
) {
  await user.click(zoneField());
  await user.click(await screen.findByRole("option", { name: optionName }));
}

async function save(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Save zone" }));
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  vi.clearAllMocks();
  mockCommand.mockImplementation(
    async (input: { timezone: string | null }) => ({
      success: true,
      data: { timezone: input.timezone },
    }),
  );
});

describe("OrganizationTimezoneForm", () => {
  it("without a stored zone is empty with the app default as the placeholder, and saves null", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "Europe/Warsaw" });

    expect(zoneField()).toHaveValue("");
    expect(zoneField()).toHaveAttribute(
      "placeholder",
      "Use the app default (Europe/Warsaw)",
    );
    await save(user);

    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({ timezone: null });
  });

  it("shows the label of the stored zone and lists only the zones", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: "America/New_York", appTimezone: "Europe/Warsaw" });
    expect(zoneField()).toHaveValue("(UTC-05:00) America/New_York");

    await user.click(zoneField());

    const names = (await screen.findAllByRole("option")).map(
      (option) => option.textContent,
    );
    expect(names).toEqual([
      "(UTC+00:00) UTC",
      "(UTC+01:00) Europe/Warsaw",
      "(UTC-05:00) America/New_York",
    ]);
  });

  it("saving a chosen zone sends it to the command", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "Europe/Warsaw" });

    await choose(user, "(UTC-05:00) America/New_York");
    await save(user);

    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({ timezone: "America/New_York" });
  });

  it("the chosen zone is shown in the field before saving", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "Europe/Warsaw" });

    await choose(user, "(UTC+01:00) Europe/Warsaw");

    await waitFor(() =>
      expect(zoneField()).toHaveValue("(UTC+01:00) Europe/Warsaw"),
    );
    expect(mockCommand).not.toHaveBeenCalled();
  });

  it("clearing the field goes back to the app default and saves null", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: "America/New_York", appTimezone: "Europe/Warsaw" });

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(zoneField()).toHaveValue("");
    await save(user);

    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({ timezone: null });
  });

  it("keeps and saves the chosen zone when the page brings another stored zone", async () => {
    const user = userEvent.setup();
    const { rerender } = renderForm({ timezone: null, appTimezone: "UTC" });
    await choose(user, "(UTC-05:00) America/New_York");

    rerender(formTree({ timezone: "Europe/Warsaw", appTimezone: "UTC" }));

    expect(zoneField()).toHaveValue("(UTC-05:00) America/New_York");
    await save(user);
    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({ timezone: "America/New_York" });
  });

  it("saving without a change sends the stored zone", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: "Europe/Warsaw", appTimezone: "UTC" });

    await save(user);

    await waitFor(() =>
      expect(mockCommand).toHaveBeenCalledWith({ timezone: "Europe/Warsaw" }),
    );
  });

  it("a success shows the saved toast and refreshes the view", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "Europe/Warsaw" });

    await choose(user, "(UTC+01:00) Europe/Warsaw");
    await save(user);

    await waitFor(() =>
      expect(mockToastSuccess).toHaveBeenCalledWith("Zone saved"),
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("a failure shows the server message and does not refresh", async () => {
    mockCommand.mockResolvedValue({
      success: false,
      error: "Brak uprawnień do zmiany ustawień organizacji",
    });
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "Europe/Warsaw" });

    await choose(user, "(UTC+01:00) Europe/Warsaw");
    await save(user);

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Brak uprawnień do zmiany ustawień organizacji",
      ),
    );
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("the combobox is named by the timezone label", () => {
    renderForm({ timezone: null, appTimezone: "UTC" });

    expect(screen.getByRole("combobox", { name: "Timezone" })).toBe(
      zoneField(),
    );
  });

  it("marks only the stored zone as chosen", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: "Europe/Warsaw", appTimezone: "UTC" });

    await user.click(zoneField());
    await screen.findAllByRole("option");

    expect(
      screen
        .getAllByRole("option", { selected: true })
        .map((option) => option.textContent),
    ).toEqual(["(UTC+01:00) Europe/Warsaw"]);
  });

  it("shows a stored zone that is not in the list and does not lose it on saving", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: "Old/Zone", appTimezone: "UTC" });
    expect(zoneField()).toHaveValue("Old/Zone");

    await save(user);

    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({ timezone: "Old/Zone" });
  });

  describe("saving state", () => {
    function pendingCommand() {
      let resolve: (value: unknown) => void = () => undefined;
      mockCommand.mockImplementation(
        () =>
          new Promise((settle) => {
            resolve = settle;
          }),
      );
      return (value: unknown) => resolve(value);
    }

    it("while the command runs the button is disabled and shows the saving text", async () => {
      pendingCommand();
      const user = userEvent.setup();
      renderForm({ timezone: null, appTimezone: "UTC" });

      await save(user);

      const busy = await screen.findByRole("button", { name: "Saving zone" });
      expect(busy).toBeDisabled();
      expect(
        screen.queryByRole("button", { name: "Save zone" }),
      ).not.toBeInTheDocument();
    });

    it("before saving the button is enabled with the save text", () => {
      renderForm({ timezone: null, appTimezone: "UTC" });

      expect(screen.getByRole("button", { name: "Save zone" })).toBeEnabled();
    });

    it.each([
      ["a success", { success: true, data: { timezone: null } }],
      ["a failure", { success: false, error: "Nie udało się" }],
    ])("after %s the button is enabled again", async (_label, outcome) => {
      const finish = pendingCommand();
      const user = userEvent.setup();
      renderForm({ timezone: null, appTimezone: "UTC" });

      await save(user);
      await screen.findByRole("button", { name: "Saving zone" });
      finish(outcome);

      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Save zone" })).toBeEnabled(),
      );
    });

    it("after a cancelled confirmation the button is enabled again", async () => {
      const user = userEvent.setup();
      renderForm({ timezone: null, appTimezone: "UTC" }, true);

      await save(user);
      const heading = await screen.findByText("Service mode");
      const dialog = heading.closest('[role="alertdialog"],[role="dialog"]');
      if (!(dialog instanceof HTMLElement)) {
        throw new Error("no service mode confirmation dialog");
      }
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Save zone" })).toBeEnabled(),
      );
      expect(mockCommand).not.toHaveBeenCalled();
    });
  });

  describe("in service mode", () => {
    async function confirmationDialog() {
      const heading = await screen.findByText("Service mode");
      const dialog = heading.closest('[role="alertdialog"],[role="dialog"]');
      if (!(dialog instanceof HTMLElement)) {
        throw new Error("no service mode confirmation dialog");
      }
      return within(dialog);
    }

    it("saving asks for confirmation before calling the command", async () => {
      const user = userEvent.setup();
      renderForm({ timezone: null, appTimezone: "Europe/Warsaw" }, true);

      await choose(user, "(UTC+01:00) Europe/Warsaw");
      await save(user);

      const dialog = await confirmationDialog();
      expect(
        dialog.getByText(
          "You are changing data of organization Acme in service mode.",
        ),
      ).toBeInTheDocument();
      expect(mockCommand).not.toHaveBeenCalled();
    });

    it("cancel leaves the command uncalled and shows no toast", async () => {
      const user = userEvent.setup();
      renderForm({ timezone: null, appTimezone: "Europe/Warsaw" }, true);

      await choose(user, "(UTC+01:00) Europe/Warsaw");
      await save(user);
      const dialog = await confirmationDialog();
      await user.click(dialog.getByRole("button", { name: "Cancel" }));

      await waitFor(() =>
        expect(screen.queryByText("Service mode")).not.toBeInTheDocument(),
      );
      expect(mockCommand).not.toHaveBeenCalled();
      expect(mockToastSuccess).not.toHaveBeenCalled();
      expect(mockToastError).not.toHaveBeenCalled();
      expect(mockRefresh).not.toHaveBeenCalled();
    });

    it("confirming calls the command with the active organization's confirmation", async () => {
      const user = userEvent.setup();
      renderForm({ timezone: null, appTimezone: "Europe/Warsaw" }, true);

      await choose(user, "(UTC+01:00) Europe/Warsaw");
      await save(user);
      const dialog = await confirmationDialog();
      await user.click(dialog.getByRole("button", { name: "Change" }));

      await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
      expect(mockCommand).toHaveBeenCalledWith(
        { timezone: "Europe/Warsaw" },
        { serviceModeConfirmed: true, organizationId: "org-7" },
      );
      await waitFor(() =>
        expect(mockToastSuccess).toHaveBeenCalledWith("Zone saved"),
      );
    });
  });
});
