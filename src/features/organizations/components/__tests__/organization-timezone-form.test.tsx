import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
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
    "timezone-search": "Search zones",
    "timezone-empty": "No zone found",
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

function renderForm(
  props: { timezone: string | null; appTimezone: string },
  serviceMode = false,
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-7"
        organizationName="Acme"
      >
        <OrganizationTimezoneForm {...props} options={OPTIONS} />
      </ServiceModeProvider>
    </NextIntlClientProvider>,
  );
}

function trigger(): HTMLElement {
  return screen.getByRole("combobox");
}

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  optionName: string,
) {
  await user.click(trigger());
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
  it("shows the app default with its zone when the organization has no zone", () => {
    renderForm({ timezone: null, appTimezone: "Europe/Warsaw" });

    expect(trigger()).toHaveTextContent("Use the app default (Europe/Warsaw)");
  });

  it("shows the label of the stored zone", () => {
    renderForm({ timezone: "America/New_York", appTimezone: "Europe/Warsaw" });

    expect(trigger()).toHaveTextContent("(UTC-05:00) America/New_York");
    expect(trigger()).not.toHaveTextContent("Use the app default");
  });

  it("lists the app default first and then every option", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "UTC" });

    await user.click(trigger());

    const names = (await screen.findAllByRole("option")).map(
      (option) => option.textContent?.trim() ?? "",
    );
    expect(names).toEqual([
      "Use the app default (UTC)",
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

  it("the chosen zone is shown on the trigger before saving", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "Europe/Warsaw" });

    await choose(user, "(UTC+01:00) Europe/Warsaw");

    await waitFor(() =>
      expect(trigger()).toHaveTextContent("(UTC+01:00) Europe/Warsaw"),
    );
    expect(mockCommand).not.toHaveBeenCalled();
  });

  it("choosing the app default sends null", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: "America/New_York", appTimezone: "Europe/Warsaw" });

    await choose(user, "Use the app default (Europe/Warsaw)");
    await save(user);

    await waitFor(() => expect(mockCommand).toHaveBeenCalledTimes(1));
    expect(mockCommand).toHaveBeenCalledWith({ timezone: null });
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

    expect(screen.getByRole("combobox", { name: "Timezone" })).toBe(trigger());
  });

  it("marks the stored zone as checked and the app default as not checked", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: "Europe/Warsaw", appTimezone: "UTC" });

    await user.click(trigger());

    expect(
      await screen.findByRole("option", { name: "(UTC+01:00) Europe/Warsaw" }),
    ).toHaveAttribute("data-checked", "true");
    expect(
      screen.getByRole("option", { name: "Use the app default (UTC)" }),
    ).toHaveAttribute("data-checked", "false");
    expect(
      screen.getByRole("option", { name: "(UTC-05:00) America/New_York" }),
    ).toHaveAttribute("data-checked", "false");
  });

  it("marks the app default as checked when the organization has no zone", async () => {
    const user = userEvent.setup();
    renderForm({ timezone: null, appTimezone: "UTC" });

    await user.click(trigger());

    expect(
      await screen.findByRole("option", { name: "Use the app default (UTC)" }),
    ).toHaveAttribute("data-checked", "true");
    expect(
      screen.getByRole("option", { name: "(UTC+01:00) Europe/Warsaw" }),
    ).toHaveAttribute("data-checked", "false");
    expect(
      screen.getByRole("option", { name: "(UTC+00:00) UTC" }),
    ).toHaveAttribute("data-checked", "false");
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
          "You are changing data of organization Acme as Web Amigos service.",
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
