import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { messagesForLocale } from "../messages";
import { ConsolePanel } from "../panel";

const mount = (extra: Record<string, unknown> = {}) =>
  render(
    <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
      <ConsolePanel
        height={300}
        viewportHeight={900}
        maximized={false}
        tabs={[{ id: "commands", label: "Commands" }]}
        activeTab="commands"
        onSelectTab={vi.fn()}
        onResize={vi.fn()}
        onToggleMaximize={vi.fn()}
        onClose={vi.fn()}
        actions={{ paused: false, onTogglePause: vi.fn(), onClear: vi.fn() }}
        {...extra}
      >
        <p>body</p>
      </ConsolePanel>
    </TestIntlProvider>,
  );

describe("console panel optional slots", () => {
  it("renders no notice and no pop-out button when they are not given", () => {
    mount();

    expect(screen.queryByRole("status")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Pop out the console" }),
    ).toBeNull();
  });

  it("renders the notice and the pop-out button when given", () => {
    mount({ notice: "Pop-up blocked", onPopOut: vi.fn() });

    expect(screen.getByRole("status").textContent).toBe("Pop-up blocked");
    expect(
      screen.getByRole("button", { name: "Pop out the console" }),
    ).toBeTruthy();
  });

  it("renders the this-page-only toggle only with a handler", () => {
    mount();

    expect(screen.queryByRole("button", { name: "This page only" })).toBeNull();
  });
});
