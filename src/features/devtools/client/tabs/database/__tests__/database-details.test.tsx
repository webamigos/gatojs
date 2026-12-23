import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  byTextContent,
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { DatabaseTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const SQL = 'SELECT "User"."id" FROM "User" WHERE "User"."organizationId" = $1';
const OTHER_SQL = 'SELECT "Post"."id" FROM "Post"';
const SHORT_SQL =
  'SELECT "User".id FROM "User" WHERE "User"."organizationId" = $1';
const FORMATTED_SQL =
  'SELECT "User".id\nFROM "User"\nWHERE "User"."organizationId" = $1';
const OTHER_FORMATTED_SQL = 'SELECT "Post".id\nFROM "Post"';

const sqlEntry = (
  seq: number,
  sql: string,
  data: Record<string, unknown> = {},
) =>
  entry(
    seq,
    "query",
    { sql, durationMs: 12, target: "User", ...data },
    { durationMs: 12 },
  );

const bypass = (seq: number) =>
  entry(seq, "tenant-scope", {
    model: "Member",
    operation: "findMany",
    outcome: "bypass",
    reason: "admin overview",
  });

const row = (name: string | RegExp) =>
  screen.getByRole("button", { name: name });

const detailsOf = (name: string) => screen.getByRole("group", { name });

const shownSql = (details: HTMLElement) =>
  Array.from(details.querySelectorAll("pre")).map((pre) => pre.textContent);

describe("DatabaseTab row selection", () => {
  beforeEach(resetStore);

  it("exposes a query row as a button that is not pressed before a click", () => {
    seed(sqlEntry(1, SQL));

    renderTab(<DatabaseTab />);

    expect(row(/SELECT "User"/).getAttribute("aria-pressed")).toBe("false");
  });

  it("shows the select-an-entry message before anything is selected", () => {
    seed(sqlEntry(1, SQL));

    renderTab(<DatabaseTab />);

    expect(
      within(detailsOf("Details")).getByText(
        "Select an entry to see its details",
      ),
    ).toBeTruthy();
  });

  it("shows the select-an-entry message in Polish", () => {
    seed(sqlEntry(1, SQL));

    renderTab(<DatabaseTab />, { locale: "pl" });

    expect(
      within(detailsOf("Szczegóły")).getByText(
        "Wybierz wpis, aby zobaczyć szczegóły",
      ),
    ).toBeTruthy();
  });

  it("shows the formatted SQL exactly once in the details after a click and marks the row pressed", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    const details = detailsOf("Details");
    expect(shownSql(details)).toEqual([FORMATTED_SQL]);
    expect(
      within(details).queryByText("Select an entry to see its details"),
    ).toBeNull();
    expect(row(/SELECT "User"/).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the details of the clicked row and not of another one", async () => {
    seed(sqlEntry(1, SQL), sqlEntry(2, OTHER_SQL, { target: "Post" }));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    const details = detailsOf("Details");
    expect(shownSql(details)).toContain(FORMATTED_SQL);
    expect(shownSql(details)).not.toContain(OTHER_FORMATTED_SQL);
    expect(within(details).getByText("User")).toBeTruthy();
    expect(row(/SELECT "Post"/).getAttribute("aria-pressed")).toBe("false");
  });

  it("moves the details to another row when it is clicked next", async () => {
    seed(sqlEntry(1, SQL), sqlEntry(2, OTHER_SQL, { target: "Post" }));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));
    await userEvent.click(row(/SELECT "Post"/));

    const details = detailsOf("Details");
    expect(shownSql(details)).toContain(OTHER_FORMATTED_SQL);
    expect(shownSql(details)).not.toContain(FORMATTED_SQL);
    expect(row(/SELECT "User"/).getAttribute("aria-pressed")).toBe("false");
  });

  it("selects a row with Enter", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    row(/SELECT "User"/).focus();
    await userEvent.keyboard("{Enter}");

    expect(shownSql(detailsOf("Details"))).toContain(FORMATTED_SQL);
  });

  it("selects a row with Space", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    row(/SELECT "User"/).focus();
    await userEvent.keyboard(" ");

    expect(shownSql(detailsOf("Details"))).toContain(FORMATTED_SQL);
  });

  it("does not select a row on an unrelated key", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    row(/SELECT "User"/).focus();
    await userEvent.keyboard("a");

    expect(shownSql(detailsOf("Details"))).not.toContain(FORMATTED_SQL);
    expect(row(/SELECT "User"/).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("DatabaseTab query details", () => {
  beforeEach(resetStore);

  it("shows the duration and the target under their labels", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    const details = detailsOf("Details");
    expect(within(details).getByText("Duration")).toBeTruthy();
    expect(within(details).getByText("12 ms")).toBeTruthy();
    expect(within(details).getByText("Target")).toBeTruthy();
    expect(within(details).getByText("User")).toBeTruthy();
  });

  it("shows the recorded params under the Parameters label", async () => {
    seed(sqlEntry(1, SQL, { params: ["org-1"] }));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    const details = detailsOf("Details");
    expect(within(details).getByText("Parameters")).toBeTruthy();
    expect(within(details).getByText(/org-1/)).toBeTruthy();
  });

  it("shows array params as values without escaped quotes", async () => {
    seed(sqlEntry(1, SQL, { params: ["org-1", 1] }));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    const details = detailsOf("Details");
    expect(within(details).getByText(/org-1/)).toBeTruthy();
    expect(within(details).getByText(/^1$/)).toBeTruthy();
    expect(details.textContent).not.toContain('\\"');
  });

  it("shows no params section when none were recorded", async () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    expect(within(detailsOf("Details")).queryByText("Parameters")).toBeNull();
  });

  it("shows the labels in Polish", async () => {
    seed(sqlEntry(1, SQL, { params: ["org-1"] }));
    renderTab(<DatabaseTab />, { locale: "pl" });

    await userEvent.click(row(/SELECT "User"/));

    const details = detailsOf("Szczegóły");
    expect(within(details).getByText("Czas trwania")).toBeTruthy();
    expect(within(details).getByText("Cel")).toBeTruthy();
    expect(within(details).getByText("Parametry")).toBeTruthy();
  });

  it("omits the Target label for a query without a target", async () => {
    seed(sqlEntry(1, SQL, { target: null }));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    expect(within(detailsOf("Details")).queryByText("Target")).toBeNull();
  });

  it("omits the Target label when the recorded data has no target key", async () => {
    seed(entry(1, "query", { sql: SQL, durationMs: 12 }, { durationMs: 12 }));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    expect(within(detailsOf("Details")).queryByText("Target")).toBeNull();
  });
});

describe("DatabaseTab tenant-scope details", () => {
  beforeEach(resetStore);

  it("shows model, operation, outcome and reason and no query layout", async () => {
    seed(bypass(1));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/Member\.findMany/));

    const details = detailsOf("Details");
    expect(within(details).getByText("Model")).toBeTruthy();
    expect(within(details).getByText("Member")).toBeTruthy();
    expect(within(details).getByText("Operation")).toBeTruthy();
    expect(within(details).getByText("findMany")).toBeTruthy();
    expect(within(details).getByText("Outcome")).toBeTruthy();
    expect(within(details).getByText("bypass")).toBeTruthy();
    expect(within(details).getByText("Reason")).toBeTruthy();
    expect(within(details).getByText("admin overview")).toBeTruthy();
    expect(within(details).queryByText("Duration")).toBeNull();
    expect(within(details).queryByText("Target")).toBeNull();
    expect(within(details).queryByText("Parameters")).toBeNull();
  });

  it("shows a refused outcome and no reason section when there is no reason", async () => {
    seed(
      entry(1, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      }),
    );
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/Member\.findMany/));

    const details = detailsOf("Details");
    expect(within(details).getByText("refused")).toBeTruthy();
    expect(within(details).queryByText("Reason")).toBeNull();
  });

  it.each([
    ["en", "Details", "warning"],
    ["pl", "Szczegóły", "ostrzeżenie"],
  ] as const)(
    "names the outcome of a warning in %s",
    async (locale, title, label) => {
      seed(
        entry(1, "tenant-scope", {
          model: "Member",
          operation: "findMany",
          outcome: "warned",
          reason: "outside-request-organization",
        }),
      );
      renderTab(<DatabaseTab />, { locale });

      await userEvent.click(row(/Member\.findMany/));

      const details = detailsOf(title);
      expect(within(details).getByText(label)).toBeTruthy();
      expect(
        within(details).getByText("outside-request-organization"),
      ).toBeTruthy();
    },
  );

  it("shows the labels in Polish", async () => {
    seed(bypass(1));
    renderTab(<DatabaseTab />, { locale: "pl" });

    await userEvent.click(row(/Member\.findMany/));

    const details = detailsOf("Szczegóły");
    expect(within(details).getByText("Model")).toBeTruthy();
    expect(within(details).getByText("Operacja")).toBeTruthy();
    expect(within(details).getByText("Wynik")).toBeTruthy();
    expect(within(details).getByText("Powód")).toBeTruthy();
  });

  it("keeps the query layout for a query when a tenant-scope row exists", async () => {
    seed(sqlEntry(1, SQL), bypass(2));
    renderTab(<DatabaseTab />);

    await userEvent.click(row(/SELECT "User"/));

    const details = detailsOf("Details");
    expect(within(details).getByText("Duration")).toBeTruthy();
    expect(within(details).queryByText("Operation")).toBeNull();
  });
});

describe("DatabaseTab row wrapping", () => {
  beforeEach(resetStore);

  it("wraps the SQL text instead of truncating it and keeps its flex parent shrinkable", () => {
    seed(sqlEntry(1, SQL));
    renderTab(<DatabaseTab />);

    const text = within(row(/SELECT "User"/)).getByText(
      byTextContent(SHORT_SQL),
    );

    expect(text.className).toMatch(/break-all|wrap-anywhere/);
    expect(text.className).not.toMatch(/\btruncate\b/);
    let flexParent = text.parentElement;
    while (
      flexParent !== null &&
      !flexParent.classList.contains("flex") &&
      flexParent !== row(/SELECT "User"/).parentElement
    ) {
      flexParent = flexParent.parentElement;
    }
    expect(flexParent?.classList.contains("flex")).toBe(true);
    expect(flexParent?.classList.contains("min-w-0")).toBe(true);
  });
});
