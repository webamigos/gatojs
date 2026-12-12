import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../__tests__/tab-test-kit";
import { CommandsTab } from "../commands";
import { EventsTab } from "../events";
import { PermissionsTab } from "../permissions";
import { RequestsTab } from "../requests";

vi.mock("next/navigation", () => ({ usePathname: () => "/en/users" }));

const PREVIEW =
  '{"key":"users.create","module":"users","input":{"note":"aaaaaaaa';

const truncated = { truncated: true, bytes: 40_000, preview: PREVIEW };

const BROWSER_TABS = [
  ["commands", "command", CommandsTab],
  ["events", "event", EventsTab],
  ["permissions", "permission", PermissionsTab],
] as const;

describe.each(BROWSER_TABS)(
  "%s tab with truncated entries",
  (_name, kind, Tab) => {
    beforeEach(resetStore);

    it("shows one row with the truncated text and the preview", () => {
      seed(entry(1, kind, truncated));

      expect(() => renderTab(<Tab />)).not.toThrow();

      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(screen.getByText("truncated")).toBeTruthy();
      expect(screen.getByText(PREVIEW)).toBeTruthy();
    });

    it("shows the truncated text in Polish", () => {
      seed(entry(1, kind, truncated));

      renderTab(<Tab />, { locale: "pl" });

      expect(screen.getByText("ucięty")).toBeTruthy();
      expect(screen.getByText(PREVIEW)).toBeTruthy();
    });

    it("opens the details of the truncated row without throwing", () => {
      seed(entry(1, kind, truncated));
      renderTab(<Tab />);

      fireEvent.click(screen.getByRole("button"));

      expect(screen.getByText("Copy as JSON")).toBeTruthy();
    });

    it("lists it next to a regular entry", () => {
      seed(
        entry(1, kind, truncated),
        entry(2, kind, { key: "users.ban", name: "user.banned" }),
      );

      renderTab(<Tab />);

      expect(screen.getAllByRole("button")).toHaveLength(2);
      expect(screen.getByText("truncated")).toBeTruthy();
    });

    it("finds the truncated row by a word of its preview", () => {
      seed(entry(1, kind, truncated));
      renderTab(<Tab />);

      fireEvent.change(screen.getByRole("searchbox"), {
        target: { value: "users.create" },
      });

      expect(screen.getByText(PREVIEW)).toBeTruthy();
    });
  },
);

describe("requests tab with truncated entries", () => {
  beforeEach(resetStore);

  it("shows a truncated request as one row with the truncated text and the preview", () => {
    seed(
      entry(
        1,
        "request",
        {
          truncated: true,
          bytes: 40_000,
          preview: '{"method":"POST","path":"/en/users"',
        },
        { requestId: "r1" },
      ),
    );

    expect(() => renderTab(<RequestsTab />)).not.toThrow();

    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText("truncated")).toBeTruthy();
    expect(
      screen.getByText('{"method":"POST","path":"/en/users"'),
    ).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
  });

  it("shows the truncated text in Polish", () => {
    seed(
      entry(
        1,
        "request",
        { truncated: true, bytes: 40_000, preview: '{"method":"POST"' },
        {
          requestId: "r1",
        },
      ),
    );

    renderTab(<RequestsTab />, { locale: "pl" });

    expect(screen.getByText("ucięty")).toBeTruthy();
  });

  it("shows a truncated child of an opened request with its preview as the label", () => {
    seed(
      entry(
        1,
        "request",
        {
          method: "POST",
          path: "/en/users",
          route: null,
          status: 200,
          type: "action",
          actionId: "a1",
        },
        { requestId: "r1" },
      ),
      entry(2, "command", truncated, { requestId: "r1" }),
    );
    renderTab(<RequestsTab />);

    fireEvent.click(screen.getByRole("button", { name: /POST \/en\/users/ }));

    expect(screen.getByText(PREVIEW)).toBeTruthy();
    expect(screen.getByText("Command")).toBeTruthy();
    expect(screen.queryByText("undefined")).toBeNull();
  });
});

describe("entry browser truncated row text", () => {
  beforeEach(resetStore);

  it("shows only the preview and the truncated badge in the row", () => {
    seed(
      entry(1, "command", {
        truncated: true,
        bytes: 40_000,
        preview: "PREVIEW",
      }),
    );

    renderTab(<CommandsTab />);

    expect(screen.getByRole("button").textContent).toBe("PREVIEWtruncated");
  });
});
