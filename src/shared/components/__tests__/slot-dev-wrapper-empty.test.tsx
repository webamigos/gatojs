import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { SlotDevWrapper } from "../slot-dev-wrapper";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SlotDevWrapper in development", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["false", false],
  ])("renders nothing for %s children", (_name, children) => {
    vi.stubEnv("NODE_ENV", "development");

    const { container } = render(
      <SlotDevWrapper id="dashboard.sections">{children}</SlotDevWrapper>,
    );

    expect(container.querySelector("[data-gato-slot]")).toBeNull();
    expect(container.innerHTML).toBe("");
  });

  it("wraps a non-empty child in a display contents element", () => {
    vi.stubEnv("NODE_ENV", "development");

    const { container } = render(
      <SlotDevWrapper id="dashboard.sections">
        <p>card</p>
      </SlotDevWrapper>,
    );

    const wrapper = container.querySelector<HTMLElement>(
      '[data-gato-slot="dashboard.sections"]',
    );
    expect(wrapper).not.toBeNull();
    expect(wrapper?.style.display).toBe("contents");
    expect(wrapper?.innerHTML).toBe("<p>card</p>");
  });
});
