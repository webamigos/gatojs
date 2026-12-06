import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import {
  LOCALES,
  suspensionMessages,
  type SuspensionLocale,
} from "./suspension-messages";

const { mockRefresh, mockBan, toastMock } = vi.hoisted(() => ({
  mockRefresh: vi.fn(),
  mockBan: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn() }),
}));
vi.mock("../../services/commands/ban-user-command", () => ({
  banUserCommand: mockBan,
}));
vi.mock("sonner", () => ({ toast: toastMock }));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { SuspendUserDialog } from "../suspend-user-dialog";

const COPY = {
  en: {
    reason: "Reason",
    submit: "Suspend account",
    duration: "Duration",
    sevenDays: "7 days",
    title: "Suspend Jan Kowalski",
    description:
      "The account is suspended in every organization. The user is signed out and cannot sign in until access is restored.",
    required: "Enter a reason for the suspension",
    tooLong: "The reason can have at most 500 characters",
    toastSuspended: "The account was suspended",
    alreadySuspended: "The account is already suspended",
    serviceTitle: "Service mode",
  },
  pl: {
    reason: "Powód",
    submit: "Zawieś konto",
    duration: "Czas trwania",
    sevenDays: "7 dni",
    title: "Zawieś konto: Jan Kowalski",
    description:
      "Konto zostanie zawieszone we wszystkich organizacjach. Użytkownik zostanie wylogowany i nie zaloguje się, dopóki dostęp nie zostanie przywrócony.",
    required: "Podaj powód zawieszenia",
    tooLong: "Powód może mieć najwyżej 500 znaków",
    toastSuspended: "Konto zostało zawieszone",
    alreadySuspended: "Konto jest już zawieszone",
    serviceTitle: "Tryb serwisowy",
  },
};

const TARGET = { id: "u1", name: "Jan Kowalski" };

function renderDialog(
  locale: SuspensionLocale,
  options: {
    serviceMode?: boolean;
    onOpenChange?: (open: boolean) => void;
  } = {},
) {
  const onOpenChange = options.onOpenChange ?? vi.fn();
  render(
    <TestIntlProvider locale={locale} messages={suspensionMessages[locale]}>
      <ServiceModeProvider
        active={options.serviceMode ?? false}
        organizationId="org-7"
        organizationName="Acme"
      >
        <SuspendUserDialog user={TARGET} open onOpenChange={onOpenChange} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
  return onOpenChange;
}

async function fillAndSubmit(
  locale: SuspensionLocale,
  reason: string,
  pickSevenDays = true,
) {
  const user = userEvent.setup();
  const dialog = within(await screen.findByRole("dialog"));
  if (reason) {
    await user.click(
      dialog.getByLabelText(COPY[locale].reason, { exact: false }),
    );
    await user.paste(reason);
  }
  if (pickSevenDays) {
    await user.click(
      dialog.getByRole("combobox", { name: COPY[locale].duration }),
    );
    await user.click(
      await screen.findByRole("option", { name: COPY[locale].sevenDays }),
    );
  }
  await user.click(dialog.getByRole("button", { name: COPY[locale].submit }));
  return user;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockBan.mockResolvedValue({
    success: true,
    data: { userId: "u1", banExpires: null },
  });
});

describe("SuspendUserDialog", () => {
  it.each(LOCALES)(
    "renders the title and the every-organization description in %s",
    async (locale) => {
      renderDialog(locale);
      const dialog = within(await screen.findByRole("dialog"));
      expect(dialog.getByText(COPY[locale].title)).toBeInTheDocument();
      expect(dialog.getByText(COPY[locale].description)).toBeInTheDocument();
    },
  );

  it.each(LOCALES)(
    "an empty reason shows the required error and does not call the command in %s",
    async (locale) => {
      renderDialog(locale);
      await fillAndSubmit(locale, "", false);
      expect(
        await screen.findByText(COPY[locale].required),
      ).toBeInTheDocument();
      expect(mockBan).not.toHaveBeenCalled();
    },
  );

  it.each(LOCALES)(
    "a 501 character reason shows the too-long error in %s",
    async (locale) => {
      renderDialog(locale);
      await fillAndSubmit(locale, "a".repeat(501), false);
      expect(await screen.findByText(COPY[locale].tooLong)).toBeInTheDocument();
      expect(mockBan).not.toHaveBeenCalled();
    },
  );

  it.each(LOCALES)(
    "submits reason and duration once, toasts, refreshes and closes in %s",
    async (locale) => {
      const onOpenChange = renderDialog(locale);
      await fillAndSubmit(locale, "spam");
      await waitFor(() => expect(mockBan).toHaveBeenCalledTimes(1));
      expect(mockBan).toHaveBeenCalledWith({
        userId: "u1",
        reason: "spam",
        duration: "7d",
      });
      expect(mockBan.mock.calls[0]).toHaveLength(1);
      await waitFor(() =>
        expect(toastMock.success).toHaveBeenCalledWith(
          COPY[locale].toastSuspended,
        ),
      );
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    },
  );

  it.each(LOCALES)(
    "a failed result shows its text unchanged and keeps the dialog open in %s",
    async (locale) => {
      mockBan.mockResolvedValue({
        success: false,
        error: COPY[locale].alreadySuspended,
      });
      const onOpenChange = renderDialog(locale);
      await fillAndSubmit(locale, "spam");
      await waitFor(() =>
        expect(toastMock.error).toHaveBeenCalledWith(
          COPY[locale].alreadySuspended,
        ),
      );
      expect(toastMock.success).not.toHaveBeenCalled();
      expect(mockRefresh).not.toHaveBeenCalled();
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
    },
  );

  it("a failed result with no text shows the generic action error", async () => {
    mockBan.mockResolvedValue({ success: false });
    renderDialog("en");
    await fillAndSubmit("en", "spam");
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("The action failed"),
    );
  });

  it("in service mode the command waits for the confirmation and receives it", async () => {
    renderDialog("en", { serviceMode: true });
    const user = await fillAndSubmit("en", "spam");
    const heading = await screen.findByText("Service mode");
    const alert = heading.closest('[role="alertdialog"]') as HTMLElement;
    expect(mockBan).not.toHaveBeenCalled();
    await user.click(within(alert).getByRole("button", { name: "Change" }));
    await waitFor(() => expect(mockBan).toHaveBeenCalledTimes(1));
    expect(mockBan).toHaveBeenCalledWith(
      { userId: "u1", reason: "spam", duration: "7d" },
      { serviceModeConfirmed: true, organizationId: "org-7" },
    );
  });

  it("cancelling the service mode dialog does not call the command, toast or refresh", async () => {
    const onOpenChange = renderDialog("en", { serviceMode: true });
    const user = await fillAndSubmit("en", "spam");
    const heading = await screen.findByText("Service mode");
    const alert = heading.closest('[role="alertdialog"]') as HTMLElement;
    await user.click(within(alert).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByText("Service mode")).toBeNull());
    expect(mockBan).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

function ReopenHarness() {
  const [open, setOpen] = useState(true);
  return (
    <TestIntlProvider locale="en" messages={suspensionMessages.en}>
      <ServiceModeProvider
        active={false}
        organizationId="org-7"
        organizationName="Acme"
      >
        <button type="button" onClick={() => setOpen(true)}>
          reopen
        </button>
        <SuspendUserDialog user={TARGET} open={open} onOpenChange={setOpen} />
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}

describe("SuspendUserDialog open, close and reset", () => {
  it("closing through the dialog reports onOpenChange(false)", async () => {
    const onOpenChange = renderDialog("en");
    const user = userEvent.setup();
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onOpenChange).not.toHaveBeenCalledWith(true);
  });

  it("reopening after a close shows an empty reason and the default duration", async () => {
    const user = userEvent.setup();
    render(<ReopenHarness />);
    const first = within(await screen.findByRole("dialog"));
    await user.click(first.getByLabelText("Reason", { exact: false }));
    await user.paste("spam");
    await user.click(first.getByRole("combobox", { name: "Duration" }));
    await user.click(await screen.findByRole("option", { name: "7 days" }));
    expect(first.getByLabelText("Reason", { exact: false })).toHaveValue(
      "spam",
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "reopen" }));
    const second = within(await screen.findByRole("dialog"));
    expect(second.getByLabelText("Reason", { exact: false })).toHaveValue("");
    expect(
      second.getByRole("combobox", { name: "Duration" }),
    ).toHaveTextContent("Until restored");
  });

  it.each(LOCALES)(
    "shows the default and the selected duration label in %s",
    async (locale) => {
      renderDialog(locale);
      const user = userEvent.setup();
      const dialog = within(await screen.findByRole("dialog"));
      const combobox = dialog.getByRole("combobox", {
        name: COPY[locale].duration,
      });
      expect(combobox).toHaveTextContent(
        locale === "en" ? "Until restored" : "Do odwołania",
      );
      await user.click(combobox);
      await user.click(
        await screen.findByRole("option", { name: COPY[locale].sevenDays }),
      );
      expect(combobox).toHaveTextContent(COPY[locale].sevenDays);
    },
  );
});
