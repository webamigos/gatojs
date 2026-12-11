import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import { describe, expect, it, vi } from "vitest";
import { messagesForLocale } from "../messages";
import { ConsolePanel } from "../panel";

describe("console panel default size state", () => {
  it("shows Maximize and not Restore when maximized is omitted", () => {
    render(
      <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
        <ConsolePanel
          height={300}
          viewportHeight={900}
          tabs={[{ id: "commands", label: "Commands" }]}
          activeTab="commands"
          onSelectTab={vi.fn()}
          onResize={vi.fn()}
          onToggleMaximize={vi.fn()}
          onClose={vi.fn()}
        >
          <p>body</p>
        </ConsolePanel>
      </TestIntlProvider>,
    );

    expect(
      screen.getByRole("button", { name: "Maximize the console" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Restore the console size" }),
    ).toBeNull();
  });
});
