import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DevConsole } from "../dev-console";

describe("dev console", () => {
  it("renders the open button with its accessible name", () => {
    const { container } = render(<DevConsole targetEnv="local" locale="pl" />);

    const button = container.querySelector("button[data-gato-devtools-button]");
    expect(button).not.toBeNull();
    expect(button?.getAttribute("aria-label")).toBe("Open GatoJS dev console");
    expect(
      screen.getByRole("button", { name: "Open GatoJS dev console" }),
    ).toBe(button);
  });

  it("carries the client marker as its display name", () => {
    expect(DevConsole.displayName).toBe("__GATO_DEVTOOLS_CLIENT__");
  });
});
