import { screen } from "@testing-library/react";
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

const refusal = (seq: number, overrides = {}) =>
  entry(
    seq,
    "tenant-scope",
    {
      model: "Member",
      operation: "findMany",
      outcome: "refused",
      reason: null,
    },
    overrides,
  );

const query = (
  seq: number,
  sql: string,
  durationMs: number,
  requestId = "r1",
) =>
  entry(
    seq,
    "query",
    { sql, durationMs, target: "User" },
    { requestId, durationMs },
  );

describe("DatabaseTab", () => {
  beforeEach(resetStore);

  it("shows the empty state when nothing was recorded", () => {
    renderTab(<DatabaseTab />);

    expect(screen.getByText("No queries recorded yet")).toBeTruthy();
  });

  it("shows the empty state in Polish", () => {
    renderTab(<DatabaseTab />, { locale: "pl" });

    expect(screen.getByText("Brak zapisanych zapytań")).toBeTruthy();
  });

  it("shows the SQL and the duration of a query", () => {
    seed(query(1, 'SELECT * FROM "User" WHERE "id" = $1', 3));

    renderTab(<DatabaseTab />);

    expect(
      screen.getByText(byTextContent('SELECT * FROM "User" WHERE id = $1')),
    ).toBeTruthy();
    expect(screen.getByText("3 ms")).toBeTruthy();
    expect(screen.queryByText("No queries recorded yet")).toBeNull();
  });

  it("shows the slow badge on a 150 ms query", () => {
    seed(query(1, "SELECT 1", 150));

    renderTab(<DatabaseTab />);

    expect(screen.getByText("slow")).toBeTruthy();
  });

  it("shows the slow badge in Polish", () => {
    seed(query(1, "SELECT 1", 150));

    renderTab(<DatabaseTab />, { locale: "pl" });

    expect(screen.getByText("wolne")).toBeTruthy();
  });

  it("shows the possible N+1 badge once on each of five repeated queries and on no other row", () => {
    seed(
      ...[1, 2, 3, 4, 5].map((n) =>
        query(n, `SELECT * FROM "User" WHERE "id" = ${n}`, 2),
      ),
      query(6, 'SELECT * FROM "Post"', 2),
    );

    renderTab(<DatabaseTab />);

    expect(screen.getAllByText("possible N+1")).toHaveLength(5);
  });

  it("shows the possible N+1 badge in Polish", () => {
    seed(
      ...[1, 2, 3, 4, 5].map((n) =>
        query(n, `SELECT * FROM "User" WHERE "id" = ${n}`, 2),
      ),
    );

    renderTab(<DatabaseTab />, { locale: "pl" });

    expect(screen.getAllByText("możliwe N+1")).toHaveLength(5);
  });

  it("shows a refusal with the refused badge and counts it", () => {
    seed(refusal(1));

    renderTab(<DatabaseTab />);

    expect(screen.getByText("Member.findMany")).toBeTruthy();
    expect(screen.getByText("refused")).toBeTruthy();
    expect(screen.getByText("Refused: 1")).toBeTruthy();
  });

  it("counts two refusals and not a bypass", () => {
    seed(
      refusal(1),
      refusal(2),
      entry(3, "tenant-scope", {
        model: "Organization",
        operation: "findMany",
        outcome: "bypass",
        reason: "admin overview",
      }),
    );

    renderTab(<DatabaseTab />);

    expect(screen.getByText("Refused: 2")).toBeTruthy();
  });

  it("shows the refusal count in Polish", () => {
    seed(refusal(1));

    renderTab(<DatabaseTab />, { locale: "pl" });

    expect(screen.getByText("Odmowy: 1")).toBeTruthy();
    expect(screen.getByText("odmowa")).toBeTruthy();
  });

  it("shows a bypass with its reason and no refusal count", () => {
    seed(
      entry(1, "tenant-scope", {
        model: "Organization",
        operation: "findMany",
        outcome: "bypass",
        reason: "admin overview",
      }),
    );

    renderTab(<DatabaseTab />);

    expect(screen.getByText("bypass")).toBeTruthy();
    expect(screen.getByText("admin overview")).toBeTruthy();
    expect(screen.queryByText(/^Refused:/)).toBeNull();
  });

  it.each([
    ["en", "warning"],
    ["pl", "ostrzeżenie"],
  ] as const)(
    "shows a warning in %s with the badge %s, the default tone and no refusal count",
    (locale, label) => {
      seed(
        entry(1, "tenant-scope", {
          model: "Member",
          operation: "findMany",
          outcome: "warned",
          reason: "outside-request-organization",
        }),
      );

      renderTab(<DatabaseTab />, { locale });

      expect(screen.getByText(label).className).toContain("bg-warning/15");
      expect(screen.getByText("outside-request-organization")).toBeTruthy();
      expect(
        screen
          .getByText("Member.findMany")
          .closest("[data-tone]")
          ?.getAttribute("data-tone"),
      ).toBe("default");
      expect(screen.queryByText(/^(Refused|Odmowy):/)).toBeNull();
    },
  );

  it("does not list entries of other tabs", () => {
    seed(
      entry(1, "command", { key: "users.ban" }),
      entry(2, "log", { level: "info", message: "hello", attributes: {} }),
    );

    renderTab(<DatabaseTab />);

    expect(screen.queryByText("users.ban")).toBeNull();
    expect(screen.queryByText("hello")).toBeNull();
    expect(screen.getByText("No queries recorded yet")).toBeTruthy();
  });

  it("shows only the entries of this page when this page only is on", () => {
    seed(
      query(1, "SELECT here", 2, "r1"),
      entry(
        2,
        "query",
        { sql: "SELECT elsewhere", durationMs: 2, target: null },
        { page: "/pl/settings" },
      ),
      entry(
        3,
        "query",
        { sql: "SELECT here too", durationMs: 2, target: null },
        { page: "/pl/dashboard" },
      ),
    );

    renderTab(<DatabaseTab />, {
      view: { frozen: null, thisPageOnly: true },
    });

    expect(screen.getByText(byTextContent("SELECT here too"))).toBeTruthy();
    expect(screen.queryByText(byTextContent("SELECT elsewhere"))).toBeNull();
    expect(screen.queryByText(byTextContent("SELECT here"))).toBeNull();
  });

  it("shows entries of every page when this page only is off", () => {
    seed(
      entry(
        1,
        "query",
        { sql: "SELECT elsewhere", durationMs: 2, target: null },
        { page: "/pl/settings" },
      ),
      entry(
        2,
        "query",
        { sql: "SELECT here", durationMs: 2, target: null },
        { page: "/pl/dashboard" },
      ),
    );

    renderTab(<DatabaseTab />);

    expect(screen.getByText(byTextContent("SELECT elsewhere"))).toBeTruthy();
    expect(screen.getByText(byTextContent("SELECT here"))).toBeTruthy();
  });
});
