import { act, fireEvent, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../__tests__/tab-test-kit";
import en from "../../messages/en.json";
import pl from "../../messages/pl.json";
import { CommandsTab } from "../commands";
import { DatabaseTab } from "../database";
import { RequestsTab } from "../requests";
import { commandData } from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const START = Date.UTC(2026, 11, 11, 10);

const envelope = (seq: number, requestId = `r${seq}`) => ({
  at: new Date(START + seq * 1000).toISOString(),
  requestId,
  durationMs: 4,
});

const label = (seq: number) => `t${String(seq).padStart(4, "0")}`;

const query = (seq: number) =>
  entry(
    seq,
    "query",
    { sql: `SELECT * FROM "${label(seq)}"`, durationMs: 4, target: null },
    envelope(seq),
  );

const request = (seq: number) =>
  entry(
    seq,
    "request",
    {
      method: "GET",
      path: `/pl/${label(seq)}`,
      route: null,
      status: 200,
      type: "other",
      actionId: null,
    },
    envelope(seq),
  );

const command = (seq: number) =>
  entry(
    seq,
    "command",
    commandData({ key: `${label(seq)}.run` }),
    envelope(seq),
  );

type ListCase = {
  name: string;
  component: ComponentType;
  make: (seq: number) => DevtoolsEntry;
  row: string;
  chosen: string;
};

const DATABASE: ListCase = {
  name: "Database",
  component: DatabaseTab,
  make: query,
  row: "ul button[aria-pressed]",
  chosen: "aria-pressed",
};

const REQUESTS: ListCase = {
  name: "Requests",
  component: RequestsTab,
  make: request,
  row: "ul button[aria-expanded]",
  chosen: "aria-expanded",
};

const BROWSER: ListCase = {
  name: "Entry browser",
  component: CommandsTab,
  make: command,
  row: "button[aria-pressed]",
  chosen: "aria-pressed",
};

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

const labelOf = (element: Element | null | undefined) =>
  /t\d{4}/.exec(element?.textContent ?? "")?.[0];

const mount = (list: ListCase, count: number, locale: "en" | "pl" = "en") => {
  seed(...range(1, count).map(list.make));
  const Component = list.component;
  const { container } = renderTab(<Component />, { locale });
  const rows = () => [
    ...container.querySelectorAll<HTMLButtonElement>(list.row),
  ];
  const rowOf = (seq: number) =>
    rows().find((row) => labelOf(row) === label(seq));
  const focusRow = (seq: number) => {
    const row = rowOf(seq);
    act(() => row?.focus());
    expect(document.activeElement).toBe(row);
  };
  return { rows, rowOf, focusRow };
};

const push = (list: ListCase, from: number, to: number) =>
  act(() => seed(...range(from, to).map(list.make)));

const more = () => screen.queryByRole("button", { name: /^Show \d+ more$/ });

const showMore = () => {
  const button = more();
  if (button === null) {
    throw new Error("no button that shows more rows");
  }
  fireEvent.click(button);
};

const press = (key: string) =>
  fireEvent.keyDown(document.activeElement as Element, { key });

beforeEach(resetStore);

describe.each([DATABASE, REQUESTS, BROWSER])("$name list", (list) => {
  it("shows the newest 200 of 1450 rows and a button for more", () => {
    const { rows } = mount(list, 1450);

    expect(rows()).toHaveLength(200);
    expect(labelOf(rows()[0])).toBe("t1450");
    expect(labelOf(rows()[199])).toBe("t1251");
    expect(screen.getByText("200 of 1450")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show 200 more" }).tagName).toBe(
      "BUTTON",
    );
  });

  it("names the button and the count in Polish", () => {
    mount(list, 1450, "pl");

    expect(screen.getByText("200 z 1450")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Pokaż 200 kolejnych" }),
    ).toBeTruthy();
  });

  it("shows no button for exactly 200 rows", () => {
    const { rows } = mount(list, 200);

    expect(rows()).toHaveLength(200);
    expect(more()).toBeNull();
    expect(screen.queryByText("200 of 200")).toBeNull();
  });

  it("holds back one row of 201 until the button is used", () => {
    const { rows, rowOf } = mount(list, 201);
    expect(rows()).toHaveLength(200);
    expect(rowOf(1)).toBeUndefined();
    expect(screen.getByText("200 of 201")).toBeTruthy();

    showMore();

    expect(rows()).toHaveLength(201);
    expect(labelOf(rows()[200])).toBe("t0001");
    expect(more()).toBeNull();
  });

  it("adds 200 rows a click and keeps the focus on the button", () => {
    const { rows } = mount(list, 650);
    act(() => more()?.focus());

    showMore();

    expect(rows()).toHaveLength(400);
    expect(labelOf(rows()[399])).toBe("t0251");
    expect(screen.getByText("400 of 650")).toBeTruthy();
    expect(more()).not.toBeNull();
    expect(document.activeElement).toBe(more());
  });

  it("keeps 200 rows when a new entry arrives", () => {
    const { rows } = mount(list, 250);

    push(list, 251, 251);

    expect(rows()).toHaveLength(200);
    expect(labelOf(rows()[0])).toBe("t0251");
    expect(labelOf(rows()[199])).toBe("t0052");
    expect(screen.getByText("200 of 251")).toBeTruthy();
  });

  it("keeps the chosen row when new entries push it past row 200", () => {
    const { rowOf } = mount(list, 250);
    fireEvent.click(rowOf(51) as HTMLElement);

    push(list, 251, 251);
    expect(rowOf(51)?.getAttribute(list.chosen)).toBe("true");
    push(list, 252, 520);

    expect(rowOf(520)).toBeTruthy();
    expect(rowOf(51)?.getAttribute(list.chosen)).toBe("true");
  });

  it("moves between the shown rows with the arrow keys, Home and End", () => {
    const { focusRow } = mount(list, 250);
    focusRow(250);

    expect(press("ArrowDown")).toBe(false);
    expect(labelOf(document.activeElement)).toBe("t0249");
    press("ArrowUp");
    expect(labelOf(document.activeElement)).toBe("t0250");
    press("ArrowUp");
    expect(labelOf(document.activeElement)).toBe("t0250");
    press("End");
    expect(labelOf(document.activeElement)).toBe("t0051");
    press("ArrowDown");
    expect(labelOf(document.activeElement)).toBe("t0051");
    press("Home");
    expect(labelOf(document.activeElement)).toBe("t0250");
  });

  it("goes to the last row that is shown after more rows were added", () => {
    const { focusRow } = mount(list, 450);
    showMore();
    focusRow(450);

    press("End");

    expect(labelOf(document.activeElement)).toBe("t0051");
  });

  it("leaves other keys to the browser", () => {
    const { focusRow } = mount(list, 3);
    focusRow(3);

    expect(press("a")).toBe(true);
    expect(labelOf(document.activeElement)).toBe("t0003");
  });
});

describe.each([DATABASE, REQUESTS, BROWSER])("$name list edges", (list) => {
  it("names the 60 rows that are left of 260 and then shows all", () => {
    const { rows } = mount(list, 260);
    expect(rows()).toHaveLength(200);
    expect(screen.getByText("200 of 260")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show 60 more" }));

    expect(rows()).toHaveLength(260);
    expect(labelOf(rows()[259])).toBe("t0001");
    expect(more()).toBeNull();
    expect(screen.queryByText(/^\d+ of 260$/)).toBeNull();
  });

  it("names the 60 rows that are left in Polish", () => {
    mount(list, 260, "pl");

    expect(screen.getByText("200 z 260")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Pokaż 60 kolejnych" }),
    ).toBeTruthy();
  });

  it("moves the focus to row 201 after the last click", () => {
    const { rows } = mount(list, 260);
    act(() => more()?.focus());

    showMore();

    expect(document.activeElement).toBe(rows()[200]);
    expect(labelOf(document.activeElement)).toBe("t0060");
  });

  it("keeps the focus on the button until the last click", () => {
    const { rows } = mount(list, 460);
    act(() => more()?.focus());

    showMore();
    expect(more()?.textContent).toBe("Show 60 more");
    expect(document.activeElement).toBe(more());
    showMore();

    expect(document.activeElement).toBe(rows()[400]);
    expect(labelOf(document.activeElement)).toBe("t0060");
  });

  it("keeps a focused row that 200 newer entries push past the window", () => {
    const { rowOf, focusRow } = mount(list, 250);
    focusRow(240);
    const focused = document.activeElement;

    push(list, 251, 450);

    expect(labelOf(rowOf(450))).toBe("t0450");
    expect(rowOf(249)).toBeUndefined();
    expect(rowOf(240)).toBe(focused);
    expect(document.activeElement).toBe(focused);
    expect(focused?.getAttribute(list.chosen)).toBe("false");
  });

  it.each(["altKey", "ctrlKey", "metaKey", "shiftKey"])(
    "leaves the arrows, Home and End with %s to the browser",
    (modifier) => {
      const { rows, rowOf, focusRow } = mount(list, 5);
      fireEvent.click(rowOf(4) as HTMLElement);
      focusRow(3);

      for (const key of ["ArrowDown", "ArrowUp", "Home", "End"]) {
        const notPrevented = fireEvent.keyDown(
          document.activeElement as Element,
          { key, [modifier]: true },
        );

        expect(notPrevented).toBe(true);
        expect(labelOf(document.activeElement)).toBe("t0003");
        expect(
          rows()
            .filter((row) => row.getAttribute(list.chosen) === "true")
            .map(labelOf),
        ).toEqual(["t0004"]);
      }
    },
  );
});

describe.each([DATABASE, BROWSER])("$name list by keyboard", (list) => {
  it("selects the row the arrows and End move to", () => {
    const { rows, focusRow } = mount(list, 250);
    const selected = () =>
      rows()
        .filter((row) => row.getAttribute("aria-pressed") === "true")
        .map(labelOf);
    focusRow(250);

    press("ArrowDown");
    expect(selected()).toEqual(["t0249"]);
    press("End");

    expect(selected()).toEqual(["t0051"]);
  });
});

describe("rows that are not shown still count", () => {
  it("marks a shown query that repeats four queries past row 200", () => {
    const repeated = (seq: number) =>
      entry(
        seq,
        "query",
        { sql: `SELECT ${seq} FROM "again"`, durationMs: 4, target: null },
        envelope(seq, "same-request"),
      );
    seed(
      ...[1, 2, 3, 4].map(repeated),
      ...range(5, 250).map(query),
      repeated(251),
    );

    renderTab(<DatabaseTab />);

    expect(screen.getAllByText("possible N+1")).toHaveLength(1);
    expect(screen.getByText("200 of 251")).toBeTruthy();
  });

  it("counts refusals past row 200", () => {
    const refusal = (seq: number) =>
      entry(
        seq,
        "tenant-scope",
        {
          model: "Member",
          operation: "findMany",
          outcome: "refused",
          reason: null,
        },
        envelope(seq),
      );
    seed(refusal(1), refusal(2), ...range(3, 250).map(query));

    renderTab(<DatabaseTab />);

    expect(screen.getByText("Refused: 2")).toBeTruthy();
    expect(screen.queryByText("Member.findMany")).toBeNull();
  });

  it("finds an entry past row 200 by its text", () => {
    const { rows } = mount(BROWSER, 450);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "T0003.run" },
    });

    expect(rows().map(labelOf)).toEqual(["t0003"]);
    expect(more()).toBeNull();
  });

  it("counts only the entries that match the text", () => {
    const { rows } = mount(BROWSER, 1450);

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: '"t0' },
    });

    expect(rows()).toHaveLength(200);
    expect(labelOf(rows()[0])).toBe("t0999");
    expect(screen.getByText("200 of 999")).toBeTruthy();
  });
});

describe("messages of the row window", () => {
  it("has the button and the count in both languages", () => {
    expect(en.entries).toMatchObject({
      showMore: "Show {count} more",
      shown: "{shown} of {total}",
    });
    expect(pl.entries).toMatchObject({
      showMore: "Pokaż {count} kolejnych",
      shown: "{shown} z {total}",
    });
  });
});

describe.each([DATABASE, REQUESTS, BROWSER])("$name list focus", (list) => {
  it("goes from the third row to the second with ArrowUp", () => {
    const { focusRow } = mount(list, 5);
    focusRow(3);

    press("ArrowUp");

    expect(labelOf(document.activeElement)).toBe("t0004");
  });

  it("may be on the list itself, where ArrowDown is left to the browser", () => {
    const failures: unknown[] = [];
    const collect = (event: ErrorEvent) => {
      event.preventDefault();
      failures.push(event.error);
    };
    const { rows } = mount(list, 5);
    const listElement = rows()[0].closest("ul") as HTMLUListElement;
    listElement.tabIndex = -1;
    window.addEventListener("error", collect);

    act(() => listElement.focus());
    const notPrevented = fireEvent.keyDown(listElement, { key: "ArrowDown" });
    window.removeEventListener("error", collect);

    expect(failures).toEqual([]);
    expect(notPrevented).toBe(true);
    expect(document.activeElement).toBe(listElement);
  });
});
