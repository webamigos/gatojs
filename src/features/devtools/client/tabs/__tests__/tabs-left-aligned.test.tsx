import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsSnapshot } from "../../../contracts/views/__tests__/fixtures";
import { TestIntlProvider } from "@/test/intl";
import { resetStore } from "../../__tests__/tab-test-kit";
import { messagesForLocale } from "../../messages";
import { ContextTabRoute } from "../context";
import { ModulesTab } from "../modules";
import { SettingsTab } from "../settings-tab";
import { SlotsTab } from "../slots";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));
vi.mock("../../../services/guard-state", () => ({
  devtoolsGuardState: async () => ({
    success: true,
    data: {
      suspended: false,
      banExpires: null,
      sessionGate: { authoritative: true, path: "/admin/users" },
      activeAdmins: 2,
      isLastActiveAdmin: false,
    },
  }),
}));
vi.mock("@/shared/components/service-mode/use-service-mode-action", () => ({
  useServiceModeAction: () => ({
    run: (
      command: (input: unknown, confirmation?: unknown) => Promise<unknown>,
      input: unknown,
    ) => command(input),
    dialog: null,
    requestConfirmation: async () => null,
  }),
}));

const answerSnapshot = () => {
  Object.defineProperty(window, "fetch", {
    configurable: true,
    writable: true,
    value: vi.fn(
      async () =>
        new Response(JSON.stringify(devtoolsSnapshot()), { status: 200 }),
    ),
  });
};

const renderTab = (tab: ReactElement) =>
  render(
    <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
      {tab}
    </TestIntlProvider>,
  );

const centred = (container: HTMLElement) =>
  Array.from(container.querySelectorAll(".mx-auto"));

const widthLimited = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("*")).filter((element) =>
    Array.from(element.classList).some((name) => name.startsWith("max-w-")),
  );

describe("tab content alignment", () => {
  beforeEach(() => {
    resetStore();
    answerSnapshot();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not centre the Context tab content and keeps a maximum width", async () => {
    const { container } = renderTab(<ContextTabRoute />);
    await screen.findByText("Page");
    await screen.findByText("MULTI_ORG");

    expect(centred(container)).toEqual([]);
    expect(widthLimited(container).length).toBeGreaterThan(0);
  });

  it("does not centre the Settings tab content and keeps a maximum width", () => {
    const { container } = renderTab(
      <SettingsTab
        shortcut="Alt+Shift+G"
        thisPageOnly={false}
        buttonHidden={false}
        onShortcutChange={() => undefined}
        onThisPageOnlyChange={() => undefined}
        onButtonHiddenChange={() => undefined}
      />,
    );
    screen.getByText("Keyboard shortcut");

    expect(centred(container)).toEqual([]);
    expect(widthLimited(container).length).toBeGreaterThan(0);
  });

  it("does not centre the Modules tab content and keeps a maximum width", async () => {
    const { container } = renderTab(<ModulesTab />);
    await screen.findByText("uploads");

    expect(centred(container)).toEqual([]);
    expect(widthLimited(container).length).toBeGreaterThan(0);
  });

  it("does not centre the Slots tab content and keeps a maximum width", () => {
    const { container } = renderTab(<SlotsTab />);
    screen.getByText("No slots or overrides recorded yet.");

    expect(centred(container)).toEqual([]);
    expect(widthLimited(container).length).toBeGreaterThan(0);
  });
});
