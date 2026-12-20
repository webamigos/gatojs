import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../../__tests__/tab-test-kit";
import { RequestsTab } from "..";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const request = (
  seq: number,
  data: Record<string, unknown>,
  durationMs: number,
  overrides = {},
) =>
  entry(
    seq,
    "request",
    {
      method: "GET",
      path: "/pl/dashboard",
      route: null,
      status: 200,
      type: "other",
      actionId: null,
      ...data,
    },
    { requestId: `r${seq}`, durationMs, ...overrides },
  );

describe("RequestsTab", () => {
  beforeEach(resetStore);

  it("shows the empty state when nothing was recorded", () => {
    renderTab(<RequestsTab />);

    expect(screen.getByText("No requests recorded yet")).toBeTruthy();
  });

  it("shows the empty state in Polish", () => {
    renderTab(<RequestsTab />, { locale: "pl" });

    expect(screen.getByText("Brak zapisanych żądań")).toBeTruthy();
  });

  it("shows a page request with its status, duration and route", () => {
    seed(request(1, { route: "/[locale]/dashboard", type: "page" }, 14));

    renderTab(<RequestsTab />);

    const row = screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ });
    expect(within(row).getByText("GET")).toBeTruthy();
    expect(within(row).getByText("/pl/dashboard")).toBeTruthy();
    expect(screen.getByText("200")).toBeTruthy();
    expect(screen.getByText("14 ms")).toBeTruthy();
    expect(screen.getByText("/[locale]/dashboard")).toBeTruthy();
  });

  it("shows a server action as POST with its action id", () => {
    seed(
      request(1, { method: "POST", type: "action", actionId: "4003abc" }, 9),
    );

    renderTab(<RequestsTab />);

    const row = screen.getByRole("button", { name: /POST\s*\/pl\/dashboard/ });
    expect(within(row).getByText("POST")).toBeTruthy();
    expect(within(row).getByText("/pl/dashboard")).toBeTruthy();
    expect(screen.getByText("action 4003abc")).toBeTruthy();
  });

  it("lists requests newest first", () => {
    seed(
      request(1, { path: "/pl/first" }, 1),
      request(2, { path: "/pl/second" }, 1),
      request(3, { path: "/pl/third" }, 1),
    );

    renderTab(<RequestsTab />);

    const rows = screen.getAllByRole("button");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/GET\s*\/pl\/third/),
      expect.stringMatching(/GET\s*\/pl\/second/),
      expect.stringMatching(/GET\s*\/pl\/first/),
    ]);
  });

  it("does not list entries of other tabs as requests", () => {
    seed(entry(1, "command", { key: "users.ban" }, { requestId: "r1" }));

    renderTab(<RequestsTab />);

    expect(screen.getByText("No requests recorded yet")).toBeTruthy();
    expect(screen.queryByText("users.ban")).toBeNull();
  });

  it("hides the entries of a request until its row is opened", () => {
    seed(
      request(1, {}, 5, { requestId: "r1" }),
      entry(2, "command", { key: "users.ban" }, { requestId: "r1" }),
    );

    renderTab(<RequestsTab />);

    expect(screen.queryByText("users.ban")).toBeNull();
  });

  it("shows the command, event and permission entries of the opened request and nothing of other requests", () => {
    seed(
      request(1, {}, 5, { requestId: "r1" }),
      request(2, { path: "/pl/other" }, 5, { requestId: "r2" }),
      entry(3, "command", { key: "users.ban" }, { requestId: "r1" }),
      entry(4, "permission", { key: "users.manage" }, { requestId: "r1" }),
      entry(5, "event", { name: "user.banned" }, { requestId: "r1" }),
      entry(6, "command", { key: "users.unban" }, { requestId: "r2" }),
    );

    renderTab(<RequestsTab />);
    fireEvent.click(
      screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ }),
    );

    expect(screen.getByText("users.ban")).toBeTruthy();
    expect(screen.getByText("users.manage")).toBeTruthy();
    expect(screen.getByText("user.banned")).toBeTruthy();
    expect(screen.queryByText("users.unban")).toBeNull();
  });

  it("closes the details when the row is clicked again", () => {
    seed(
      request(1, {}, 5, { requestId: "r1" }),
      entry(2, "command", { key: "users.ban" }, { requestId: "r1" }),
    );

    renderTab(<RequestsTab />);
    const row = screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ });
    fireEvent.click(row);
    fireEvent.click(row);

    expect(screen.queryByText("users.ban")).toBeNull();
  });

  it("says a request has no related entries when it has none", () => {
    seed(request(1, {}, 5, { requestId: "r1" }));

    renderTab(<RequestsTab />);
    fireEvent.click(
      screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ }),
    );

    expect(screen.getByText("No related entries")).toBeTruthy();
  });

  it("says a request has no related entries in Polish", () => {
    seed(request(1, {}, 5, { requestId: "r1" }));

    renderTab(<RequestsTab />, { locale: "pl" });
    fireEvent.click(
      screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ }),
    );

    expect(screen.getByText("Brak powiązanych wpisów")).toBeTruthy();
  });

  it("keeps the children of two requests with the same path apart", () => {
    seed(
      request(1, {}, 5, { requestId: "ra", page: "/pl/dashboard" }),
      request(2, {}, 5, { requestId: "rb", page: "/pl/dashboard" }),
      entry(
        3,
        "command",
        { key: "only.a" },
        { requestId: "ra", page: "/pl/dashboard" },
      ),
      entry(
        4,
        "command",
        { key: "only.b" },
        { requestId: "rb", page: "/pl/dashboard" },
      ),
    );

    renderTab(<RequestsTab />);
    const rows = screen.getAllByRole("button");
    fireEvent.click(rows[1]);

    expect(screen.getByText("only.a")).toBeTruthy();
    expect(screen.queryByText("only.b")).toBeNull();
    expect(within(document.body).queryAllByText("only.a")).toHaveLength(1);
  });

  it("shows only the requests of this page when this page only is on", () => {
    seed(
      request(1, { path: "/pl/settings" }, 1, { page: "/pl/settings" }),
      request(2, { path: "/pl/dashboard" }, 1, { page: "/pl/dashboard" }),
    );

    renderTab(<RequestsTab />, { view: { frozen: null, thisPageOnly: true } });

    expect(screen.getByText("/pl/dashboard")).toBeTruthy();
    expect(screen.queryByText("/pl/settings")).toBeNull();
  });

  it("titles a server action with the key of its command", () => {
    seed(
      request(
        1,
        {
          method: "POST",
          path: "/en/users",
          type: "action",
          actionId: "4003abc",
        },
        9,
        {
          requestId: "r1",
        },
      ),
      entry(2, "command", { key: "users.create" }, { requestId: "r1" }),
    );

    renderTab(<RequestsTab />);

    const row = screen.getByRole("button", { name: /\/en\/users/ });
    expect(within(row).getByText("POST")).toBeTruthy();
    expect(row.textContent).toContain("/en/users");
    expect(row.textContent).toContain("users.create");
    expect(screen.getByText("action 4003abc")).toBeTruthy();
  });

  it("shows a context child with the Context badge and its outcome, never the kind twice", () => {
    seed(
      request(1, {}, 5, { requestId: "r1" }),
      entry(
        2,
        "context",
        { outcome: "ok", organizationId: "org-1" },
        { requestId: "r1" },
      ),
    );

    renderTab(<RequestsTab />);
    fireEvent.click(
      screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ }),
    );

    expect(screen.getByText("Context")).toBeTruthy();
    expect(screen.getByText("ok")).toBeTruthy();
    expect(screen.queryByText("context")).toBeNull();
  });

  it("shows slot and override children with their own badge and name", () => {
    seed(
      request(1, {}, 5, { requestId: "r1" }),
      entry(
        2,
        "slot",
        { slot: "users.table.actions", contributions: [] },
        { requestId: "r1" },
      ),
      entry(
        3,
        "override",
        { handle: "users.invite-dialog", source: null, outcome: "core" },
        { requestId: "r1" },
      ),
    );

    renderTab(<RequestsTab />);
    fireEvent.click(
      screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ }),
    );

    expect(screen.getByText("Slot")).toBeTruthy();
    expect(screen.getByText("Override")).toBeTruthy();
    expect(screen.getByText("users.table.actions")).toBeTruthy();
    expect(screen.getByText("users.invite-dialog")).toBeTruthy();
    expect(screen.queryByText("slot")).toBeNull();
    expect(screen.queryByText("override")).toBeNull();
  });

  it("shows the Polish badges of context, slot and override children", () => {
    seed(
      request(1, {}, 5, { requestId: "r1" }),
      entry(
        2,
        "context",
        { outcome: "ok", organizationId: "org-1" },
        { requestId: "r1" },
      ),
      entry(
        3,
        "slot",
        { slot: "users.table.actions", contributions: [] },
        { requestId: "r1" },
      ),
      entry(
        4,
        "override",
        { handle: "users.invite-dialog", source: null, outcome: "core" },
        { requestId: "r1" },
      ),
    );

    renderTab(<RequestsTab />, { locale: "pl" });
    fireEvent.click(
      screen.getByRole("button", { name: /GET\s*\/pl\/dashboard/ }),
    );

    expect(screen.getByText("Kontekst")).toBeTruthy();
    expect(screen.getByText("Slot")).toBeTruthy();
    expect(screen.getByText("Nadpisanie")).toBeTruthy();
  });
});
