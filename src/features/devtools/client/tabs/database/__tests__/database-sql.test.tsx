import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  byTextContent,
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { DatabaseTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const SQL =
  'SELECT "public"."users"."id" FROM "public"."users" WHERE "public"."users"."id" = $1';
const SHORT = "SELECT users.id FROM users WHERE users.id = $1";
const FORMATTED = "SELECT users.id\nFROM users\nWHERE users.id = $1";

const sqlEntry = (seq: number, sql: string) =>
  entry(
    seq,
    "query",
    { sql, durationMs: 12, target: "User" },
    { durationMs: 12 },
  );

const row = () => screen.getByRole("button", { name: /SELECT users\.id/ });

const detailsOf = (name: string) => screen.getByRole("group", { name });

const shownSql = (details: HTMLElement) =>
  Array.from(details.querySelectorAll("pre")).map((pre) => pre.textContent);

const sqlRoleOf = (element: HTMLElement) =>
  element.closest("[data-sql]")?.getAttribute("data-sql");

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

function recordingClipboard() {
  const copied: string[] = [];
  mockClipboard(async (text: string) => {
    copied.push(text);
  });
  return copied;
}

describe("DatabaseTab SQL in the list", () => {
  beforeEach(resetStore);

  it("shows the shortened SQL of a query row", () => {
    seed(sqlEntry(1, SQL));

    renderTab(<DatabaseTab />);

    expect(within(row()).getByText(byTextContent(SHORT))).toBeTruthy();
    expect(row().textContent).not.toContain('"public"');
  });

  it("marks SELECT as a keyword, the table after FROM as the main table and $1 as a parameter", () => {
    seed(sqlEntry(1, SQL));

    renderTab(<DatabaseTab />);

    const listed = row();
    expect(sqlRoleOf(within(listed).getByText("SELECT"))).toBe("keyword");
    expect(sqlRoleOf(within(listed).getByText("FROM"))).toBe("keyword");
    expect(sqlRoleOf(within(listed).getByText("$1"))).toBe("parameter");
    const tables = Array.from(listed.querySelectorAll('[data-sql="table"]'));
    expect(new Set(tables.map((table) => table.textContent))).toEqual(
      new Set(["users"]),
    );
  });

  it("marks the table after the FROM keyword", () => {
    seed(sqlEntry(1, SQL));

    renderTab(<DatabaseTab />);

    const from = within(row()).getByText("FROM");
    const marked = Array.from(
      row().querySelectorAll('[data-sql="table"]'),
    ).filter(
      (table) =>
        from.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(marked.length).toBeGreaterThan(0);
  });

  it("does not mark a word as the main table when the query has none", () => {
    seed(sqlEntry(1, "SELECT 1"));

    renderTab(<DatabaseTab />);

    const listed = screen.getByRole("button", { name: /SELECT 1/ });
    expect(listed.querySelector('[data-sql="table"]')).toBeNull();
    expect(sqlRoleOf(within(listed).getByText("SELECT"))).toBe("keyword");
  });
});

describe("DatabaseTab SQL in the details", () => {
  beforeEach(resetStore);
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the formatted SQL after selecting a query", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    await userEvent.click(row());

    expect(shownSql(detailsOf("Details"))).toContain(FORMATTED);
    expect(shownSql(detailsOf("Details"))).not.toContain(SQL);
  });

  it("marks keywords and the parameter in the formatted SQL", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    await userEvent.click(row());

    const details = detailsOf("Details");
    expect(sqlRoleOf(within(details).getByText("WHERE"))).toBe("keyword");
    expect(sqlRoleOf(within(details).getByText("$1"))).toBe("parameter");
  });

  it("shows the original SQL exactly after pressing Raw and the formatted SQL after pressing Formatted", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);
    await userEvent.click(row());
    const details = detailsOf("Details");

    const raw = within(details).getByRole("button", { name: "Raw" });
    expect(raw.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(raw);

    expect(shownSql(details)).toContain(SQL);
    expect(shownSql(details)).not.toContain(FORMATTED);
    expect(shownSql(details)).not.toContain(SHORT);

    await userEvent.click(
      within(details).getByRole("button", { name: "Formatted" }),
    );

    expect(shownSql(details)).toContain(FORMATTED);
    expect(shownSql(details)).not.toContain(SQL);
  });

  it("names the Raw and Formatted buttons in Polish", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />, { locale: "pl" });
    await userEvent.click(row());
    const details = detailsOf("Szczegóły");

    await userEvent.click(
      within(details).getByRole("button", { name: "Surowe" }),
    );

    expect(shownSql(details)).toContain(SQL);

    await userEvent.click(
      within(details).getByRole("button", { name: "Sformatowane" }),
    );

    expect(shownSql(details)).toContain(FORMATTED);
  });

  it("copies the original SQL exactly and then says Copied", async () => {
    const copied = recordingClipboard();
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);
    await userEvent.click(row());
    const details = detailsOf("Details");

    fireEvent.click(within(details).getByRole("button", { name: "Copy SQL" }));

    expect(copied).toEqual([SQL]);
    expect(
      await within(details).findByRole("button", { name: "Copied" }),
    ).toBeTruthy();
  });

  it("copies the original SQL exactly while the raw view is shown", async () => {
    const copied = recordingClipboard();
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);
    await userEvent.click(row());
    const details = detailsOf("Details");
    await userEvent.click(within(details).getByRole("button", { name: "Raw" }));

    fireEvent.click(within(details).getByRole("button", { name: "Copy SQL" }));

    expect(copied).toEqual([SQL]);
  });

  it("copies the SQL of the selected query and not of another one", async () => {
    const copied = recordingClipboard();
    const other = 'SELECT "public"."posts"."id" FROM "public"."posts"';
    seed(sqlEntry(1, SQL), sqlEntry(2, other));
    renderTab(<DatabaseTab />);
    await userEvent.click(
      screen.getByRole("button", { name: /SELECT posts\.id/ }),
    );

    fireEvent.click(
      within(detailsOf("Details")).getByRole("button", { name: "Copy SQL" }),
    );

    expect(copied).toEqual([other]);
  });

  it("says Skopiowano after copying in Polish", async () => {
    recordingClipboard();
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />, { locale: "pl" });
    await userEvent.click(row());
    const details = detailsOf("Szczegóły");

    fireEvent.click(
      within(details).getByRole("button", { name: "Kopiuj SQL" }),
    );

    expect(
      await within(details).findByRole("button", { name: "Skopiowano" }),
    ).toBeTruthy();
  });

  it("says Copied for 2 seconds and then Copy SQL again", async () => {
    recordingClipboard();
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);
    fireEvent.click(row());
    const details = detailsOf("Details");
    vi.useFakeTimers();

    fireEvent.click(within(details).getByRole("button", { name: "Copy SQL" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      within(details).getByRole("button", { name: "Copied" }),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1999);
    });

    expect(
      within(details).getByRole("button", { name: "Copied" }),
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(
      within(details).getByRole("button", { name: "Copy SQL" }),
    ).toBeTruthy();
    expect(
      within(details).queryByRole("button", { name: "Copied" }),
    ).toBeNull();
  });

  it("does not say Copied when the clipboard refuses the write", async () => {
    mockClipboard(async () => {
      throw new Error("denied");
    });
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);
    await userEvent.click(row());
    const details = detailsOf("Details");

    await act(async () => {
      fireEvent.click(
        within(details).getByRole("button", { name: "Copy SQL" }),
      );
      await Promise.resolve();
    });

    expect(
      within(details).queryByRole("button", { name: "Copied" }),
    ).toBeNull();
    expect(
      within(details).getByRole("button", { name: "Copy SQL" }),
    ).toBeTruthy();
  });

  it("shows no SQL toolbar for a tenant-scope entry", async () => {
    seed(
      entry(1, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "bypass",
        reason: "admin overview",
      }),
    );
    renderTab(<DatabaseTab />);

    await userEvent.click(
      screen.getByRole("button", { name: /Member\.findMany/ }),
    );

    const details = detailsOf("Details");
    expect(
      within(details).queryByRole("button", { name: "Copy SQL" }),
    ).toBeNull();
    expect(within(details).queryByRole("button", { name: "Raw" })).toBeNull();
  });
});
