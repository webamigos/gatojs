import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { rowControlProps, useRowFocus } from "../use-row-focus";

interface RowsProps {
  shownLater: readonly string[];
  disabledLater: readonly string[];
}

function Rows({ shownLater, disabledLater }: RowsProps) {
  const [rowIds, setRowIds] = useState<readonly string[]>(["a", "b", "c"]);
  const [disabled, setDisabled] = useState<readonly string[]>([]);
  const { regionRef, rowMayLeave } = useRowFocus(rowIds);

  function refresh(): void {
    rowMayLeave("b", "archive");
    setRowIds([...shownLater]);
    setDisabled(disabledLater);
  }

  return (
    <>
      <div ref={regionRef} role="group" aria-label="Rows" tabIndex={-1}>
        {rowIds.map((id) => (
          <button
            key={id}
            type="button"
            disabled={disabled.includes(id)}
            {...rowControlProps("archive", id)}
          >
            {`Archive ${id}`}
          </button>
        ))}
      </div>
      <output onClick={refresh}>Refresh</output>
    </>
  );
}

function refreshWithNothingFocused(rows: RowsProps): void {
  render(<Rows {...rows} />);
  expect(document.body).toHaveFocus();
  act(() => screen.getByText("Refresh").click());
}

describe("a list after a row that could have left", () => {
  it.each([
    ["on", []],
    ["off", ["b"]],
  ])(
    "leaves the focus alone when the row stays with its button %s",
    (_state, disabledLater) => {
      refreshWithNothingFocused({
        shownLater: ["a", "b", "c"],
        disabledLater,
      });

      expect(screen.getByRole("button", { name: "Archive b" })).toBeVisible();
      expect(document.body).toHaveFocus();
    },
  );

  it("moves the focus to the button of the next row when the row left", () => {
    refreshWithNothingFocused({ shownLater: ["a", "c"], disabledLater: [] });

    expect(screen.getByRole("button", { name: "Archive c" })).toHaveFocus();
  });
});
