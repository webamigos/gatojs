import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { messagesForLocale } from "../messages";
import { ConsolePanel } from "../panel";

const mount = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messagesForLocale("en")}>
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
      >
        <p>body</p>
      </ConsolePanel>
    </NextIntlClientProvider>,
  );

describe("console panel without actions", () => {
  it("renders without the pause, clear and page buttons", () => {
    mount();

    expect(screen.getByRole("region")).toBeTruthy();
    expect(screen.getByText("body")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pause view" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Resume view" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear entries" })).toBeNull();
    expect(screen.queryByRole("button", { name: "This page only" })).toBeNull();
  });

  it("keeps the maximize and close buttons", () => {
    mount();

    expect(
      screen.getByRole("button", { name: "Maximize the console" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Close the console" }),
    ).toBeTruthy();
  });
});
