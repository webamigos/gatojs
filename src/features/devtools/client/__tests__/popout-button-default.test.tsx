import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { ConsoleButton } from "../button";
import { messagesForLocale } from "../messages";

describe("console button popped-out default", () => {
  it("is not marked popped out unless asked", () => {
    const { container } = render(
      <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
        <ConsoleButton
          bottom={100}
          viewportHeight={900}
          onOpen={vi.fn()}
          onMove={vi.fn()}
        />
      </TestIntlProvider>,
    );
    const button = container.querySelector("button") as HTMLElement;

    expect(button.getAttribute("data-popped-out")).toBeNull();
    expect(button.getAttribute("title")).toBe("Open GatoJS dev console");
  });
});
