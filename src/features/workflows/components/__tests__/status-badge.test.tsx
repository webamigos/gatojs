import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => {
  throw new Error("the badge reached server-only code");
});
vi.mock("next-intl/server", () => {
  throw new Error("the badge reached next-intl/server");
});
vi.mock("@/shared/lib/prisma", () => {
  throw new Error("the badge reached the database");
});

import type { StatusView } from "../../contracts/status-view.types";
import { StatusBadge } from "../status-badge";

describe("StatusBadge", () => {
  it.each([
    "secondary",
    "info",
    "warning",
    "success",
    "destructive",
    "outline",
    "violet",
    "cyan",
  ] satisfies StatusView["badge"][])(
    "shows the label in the variant %s, without server code",
    (badge) => {
      render(<StatusBadge view={{ label: "Approved", badge }} />);

      expect(screen.getByText("Approved")).toHaveAttribute(
        "data-variant",
        badge,
      );
    },
  );

  it("shows a raw status name as text", () => {
    const { container } = render(
      <StatusBadge view={{ label: "<b>old</b>", badge: "outline" }} />,
    );

    expect(container).toHaveTextContent("<b>old</b>");
  });

  it.each([
    ["Submitted", "1 of 2", "Submitted · 1 of 2"],
    ["Złożona", "1 z 2", "Złożona · 1 z 2"],
    ["Submitted", "<b>1</b>", "Submitted · <b>1</b>"],
  ])("shows after %s the note %s", (label, note, text) => {
    const { container } = render(
      <StatusBadge view={{ label, badge: "info" }} note={note} />,
    );

    expect(container.textContent).toBe(text);
    expect(container.querySelectorAll("[data-slot='badge']")).toHaveLength(1);
    expect(container.querySelector("[data-slot='badge']")).toHaveAttribute(
      "data-variant",
      "info",
    );
  });

  it("gives the note to a screen reader as a part of the name", () => {
    render(
      <button type="button">
        <StatusBadge
          view={{ label: "Submitted", badge: "info" }}
          note="1 of 2"
        />
      </button>,
    );

    expect(screen.getByRole("button")).toHaveAccessibleName(
      "Submitted · 1 of 2",
    );
  });

  it.each([
    ["is missing", {}],
    ["is undefined", { note: undefined }],
  ])("is one element with only the label when the note %s", (_case, props) => {
    const { container } = render(
      <StatusBadge view={{ label: "Submitted", badge: "info" }} {...props} />,
    );
    const badge = container.firstElementChild;

    expect(container.querySelectorAll("*")).toHaveLength(1);
    expect(badge?.tagName).toBe("SPAN");
    expect(badge?.innerHTML).toBe("Submitted");
    expect(badge?.childNodes).toHaveLength(1);
    expect(badge?.getAttributeNames().sort()).toEqual([
      "class",
      "data-size",
      "data-slot",
      "data-variant",
    ]);
  });
});
