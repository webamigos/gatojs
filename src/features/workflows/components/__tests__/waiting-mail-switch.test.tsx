import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { command, toast } = vi.hoisted(() => ({
  command: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("../../services/commands/set-waiting-mail-command", () => ({
  setWaitingMailCommand: command,
}));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TestIntlProvider } from "@/test/intl";
import { WaitingMailSwitch } from "../waiting-mail-switch";
import { answerServiceMode } from "./transition-actions-fixture";
import { workflowMessages, type WorkflowLocale } from "./workflow-messages";

const ORGANIZATION_ID = "01a27925-0900-7000-8000-00000000000a";
const NAME = "E-mail me when something new is waiting";

beforeEach(() => {
  command.mockResolvedValue({ success: true });
});

function renderSwitch({
  enabled = true,
  locale = "en",
  serviceMode = false,
}: {
  enabled?: boolean;
  locale?: WorkflowLocale;
  serviceMode?: boolean;
} = {}) {
  render(
    <TestIntlProvider locale={locale} messages={workflowMessages[locale]}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId={ORGANIZATION_ID}
        organizationName="Acme"
      >
        <WaitingMailSwitch enabled={enabled} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
  return userEvent.setup();
}

function mailSwitch(): HTMLElement {
  return screen.getByRole("switch", { name: NAME });
}

describe("the switch of the mail about waiting records", () => {
  it.each([
    ["en", "E-mail me when something new is waiting"],
    ["pl", "Wysyłaj mi e-mail, gdy czeka coś nowego"],
  ] as const)(
    "has a visible label that names it in %s, and a state",
    (locale, name) => {
      renderSwitch({ locale });

      expect(screen.getByRole("switch", { name })).toBeChecked();
      expect(screen.getByText(name)).toBeVisible();
    },
  );

  it("is off for a person who turned the mail off", () => {
    renderSwitch({ enabled: false });

    expect(mailSwitch()).not.toBeChecked();
  });

  it.each([
    ["off", true, false],
    ["on", false, true],
  ])("turns the mail %s and stays there", async (_name, before, after) => {
    const user = renderSwitch({ enabled: before });

    await user.click(mailSwitch());

    await waitFor(() =>
      expect(command.mock.calls).toEqual([[{ enabled: after }]]),
    );
    await waitFor(() =>
      expect(mailSwitch().getAttribute("aria-checked")).toBe(String(after)),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("can be used with the label and with the keyboard", async () => {
    const user = renderSwitch();

    await user.click(screen.getByText(NAME));
    await waitFor(() => expect(mailSwitch()).not.toBeChecked());

    act(() => mailSwitch().focus());
    await user.keyboard(" ");
    await waitFor(() => expect(mailSwitch()).toBeChecked());

    expect(command.mock.calls).toEqual([
      [{ enabled: false }],
      [{ enabled: true }],
    ]);
  });

  it.each([
    ["on", true],
    ["off", false],
  ])(
    "goes back to %s and shows the reason when the change is refused",
    async (_name, before) => {
      command.mockResolvedValue({
        success: false,
        code: "workflows.mail-setting-failed",
        error: "The setting could not be saved",
      });
      const user = renderSwitch({ enabled: before });

      await user.click(mailSwitch());

      await waitFor(() =>
        expect(toast.error.mock.calls).toEqual([
          ["The setting could not be saved"],
        ]),
      );
      await waitFor(() =>
        expect(mailSwitch().getAttribute("aria-checked")).toBe(String(before)),
      );
    },
  );

  it("goes back when the server cannot be reached", async () => {
    command.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = renderSwitch();

    await user.click(mailSwitch());

    await waitFor(() =>
      expect(toast.error.mock.calls).toEqual([
        ["Connection error. Please try again."],
      ]),
    );
    await waitFor(() => expect(mailSwitch()).toBeChecked());
  });

  it("sends one change while the previous one is not saved yet", async () => {
    const saved = Promise.withResolvers<{ success: true }>();
    command.mockReturnValue(saved.promise);
    const user = renderSwitch();

    await user.click(mailSwitch());
    await user.click(mailSwitch());

    expect(command).toHaveBeenCalledTimes(1);
    await act(async () => saved.resolve({ success: true }));
    await waitFor(() => expect(mailSwitch()).not.toBeChecked());
  });
});

describe("the switch in service mode", () => {
  it("sends the confirmation of this organization", async () => {
    const user = renderSwitch({ serviceMode: true });

    await user.click(mailSwitch());
    expect(command).not.toHaveBeenCalled();
    await answerServiceMode(user, "Change");

    await waitFor(() =>
      expect(command.mock.calls).toEqual([
        [
          { enabled: false },
          { serviceModeConfirmed: true, organizationId: ORGANIZATION_ID },
        ],
      ]),
    );
  });

  it("changes nothing after Cancel", async () => {
    const user = renderSwitch({ serviceMode: true });

    await user.click(mailSwitch());
    await answerServiceMode(user, "Cancel");

    await waitFor(() => expect(mailSwitch()).toBeChecked());
    expect(command).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
