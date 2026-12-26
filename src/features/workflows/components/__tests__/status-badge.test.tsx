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
});
