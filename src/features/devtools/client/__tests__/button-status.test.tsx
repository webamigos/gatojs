import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import { describe, expect, it, vi } from "vitest";
import { ConsoleButton, type ConsoleButtonProps } from "../button";
import { messagesForLocale } from "../messages";

const mount = (props: Partial<ConsoleButtonProps> = {}) =>
  render(
    <TestIntlProvider locale="en" messages={messagesForLocale("en")}>
      <ConsoleButton
        bottom={100}
        viewportHeight={900}
        onOpen={vi.fn()}
        onMove={vi.fn()}
        {...props}
      />
    </TestIntlProvider>,
  );

describe("console button status", () => {
  it("marks the error dot with data-status error", () => {
    mount({ status: "error" });

    expect(
      screen
        .getByRole("img", { name: "New errors" })
        .getAttribute("data-status"),
    ).toBe("error");
  });

  it("marks the hint dot with data-status hint", () => {
    mount({ status: "hint" });

    expect(
      screen
        .getByRole("img", { name: "New hints" })
        .getAttribute("data-status"),
    ).toBe("hint");
  });

  it("renders no dot and no description for a null status", () => {
    const { container } = mount({ status: null });

    expect(container.querySelector("[data-status]")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("button").hasAttribute("aria-describedby")).toBe(
      false,
    );
  });

  it("renders no dot when the status is omitted", () => {
    const { container } = mount();

    expect(container.querySelector("[data-status]")).toBeNull();
  });

  it("has a normal pupil when narrowPupil is omitted", () => {
    mount();

    expect(screen.getByRole("button").getAttribute("data-pupil")).toBe(
      "normal",
    );
  });

  it("narrows the pupil when narrowPupil is true", () => {
    mount({ narrowPupil: true });

    expect(screen.getByRole("button").getAttribute("data-pupil")).toBe(
      "narrow",
    );
  });

  it("renders no status text element for a null status", () => {
    const { container } = mount({ status: null });

    expect(container.querySelector(".sr-only")).toBeNull();
    expect(screen.getByRole("button").textContent).toBe("");
  });

  it("renders the status text element for an error status", () => {
    const { container } = mount({ status: "error" });

    expect(container.querySelector(".sr-only")?.textContent).toBe("New errors");
  });
});
