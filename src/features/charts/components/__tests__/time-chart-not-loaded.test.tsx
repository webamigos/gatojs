import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";

vi.mock("../time-chart-plot", () => {
  throw new Error("the file is gone");
});

import { TimeChart } from "../time-chart";
import { chartsMessages } from "./charts-messages";

it("keeps the table when the file of the plot does not load", async () => {
  render(
    <TestIntlProvider locale="en" messages={chartsMessages.en}>
      <TimeChart
        title="Cost of AI"
        kind="line"
        step="day"
        days={["2026-12-30", "2026-12-31"]}
        series={[{ key: "chat", label: "Chat", values: [1, 7] }]}
        format={{ kind: "number" }}
      />
    </TestIntlProvider>,
  );

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The chart did not load. Refresh the page or open the table",
  );

  await userEvent.click(
    screen.getByRole("button", { name: "Show as a table" }),
  );

  expect(screen.getByRole("cell", { name: "7" })).toBeVisible();
});
