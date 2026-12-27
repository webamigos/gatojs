import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InlineAlert } from "../alert";

function tagsNextToTheTitle(): string[] {
  const texts = screen.getByText("Disk is full").parentElement;
  return Array.from(texts?.children ?? []).map(({ tagName }) => tagName);
}

describe("InlineAlert", () => {
  it("has only the title when nothing else is given", () => {
    render(<InlineAlert variant="warning" title="Disk is full" />);

    expect(tagsNextToTheTitle()).toEqual(["P"]);
  });

  it("has only the title and the description without an action", () => {
    render(
      <InlineAlert
        variant="destructive"
        title="Disk is full"
        description="Remove a file"
      />,
    );

    expect(tagsNextToTheTitle()).toEqual(["P", "P"]);
  });

  it("has the action inside the alert", () => {
    render(
      <InlineAlert
        variant="warning"
        title="Disk is full"
        action={<button type="button">Clean up</button>}
      />,
    );

    expect(screen.getByRole("alert")).toContainElement(
      screen.getByRole("button", { name: "Clean up" }),
    );
  });
});
