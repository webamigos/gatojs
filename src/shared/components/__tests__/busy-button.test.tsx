import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BusyButton } from "../busy-button";

const button = () => screen.getByRole("button", { name: "Load older" });
const spinner = () => button().querySelector(".animate-spin");

describe("BusyButton", () => {
  it("is a usable button without a spinner by default", async () => {
    const onClick = vi.fn();
    render(<BusyButton onClick={onClick}>Load older</BusyButton>);

    await userEvent.setup().click(button());

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button()).not.toHaveAttribute("aria-disabled", "true");
    expect(spinner()).toBeNull();
  });

  it("passes the props of a button on", () => {
    render(
      <BusyButton type="submit" className="w-full">
        Load older
      </BusyButton>,
    );

    expect(button()).toHaveAttribute("type", "submit");
    expect(button()).toHaveClass("w-full");
  });

  // WHY: jsdom keeps the focus on a natively disabled button, browsers drop it.
  it("that gets busy keeps the focus and is not natively disabled", () => {
    const { rerender } = render(<BusyButton>Load older</BusyButton>);
    button().focus();

    rerender(<BusyButton busy>Load older</BusyButton>);

    expect(button()).toHaveFocus();
    expect(button()).toHaveAttribute("aria-disabled", "true");
    expect(button()).not.toHaveAttribute("disabled");
    expect(spinner()).toHaveAttribute("aria-hidden", "true");
  });

  it.each([
    ["busy", { busy: true }],
    ["disabled", { disabled: true }],
  ])("that is %s ignores a click, Enter and Space", async (_name, props) => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <BusyButton onClick={onClick} {...props}>
        Load older
      </BusyButton>,
    );

    await user.click(button());
    button().focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(button()).toHaveFocus();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("that is only disabled has no spinner", () => {
    render(<BusyButton disabled>Load older</BusyButton>);

    expect(button()).toHaveAttribute("aria-disabled", "true");
    expect(spinner()).toBeNull();
  });
});
