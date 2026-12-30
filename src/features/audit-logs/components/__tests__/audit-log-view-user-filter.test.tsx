import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import auditLogsEn from "../../i18n/en.json";
import auditLogsPl from "../../i18n/pl.json";

const { stableRouter, currentSearch, server } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "" },
  server: vi.fn<typeof fetch>(),
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));
vi.mock("@/modules.client.generated", async () => ({
  clientModules: [(await import("../../module")).default],
}));

import { AuditLogView } from "../audit-log-view";

const ADA = {
  value: "01a27925-0900-7000-8000-000000000001",
  label: "Ada Lovelace",
};
const ALAN = {
  value: "01a27925-0900-7000-8000-000000000002",
  label: "Alan Turing",
};

function renderView(
  locale: "en" | "pl",
  userId?: string,
  selectedActor: typeof ADA | null = null,
) {
  render(
    <TestIntlProvider
      locale={locale}
      messages={{
        ...(locale === "en" ? coreEn : corePl),
        "audit-logs": locale === "en" ? auditLogsEn : auditLogsPl,
      }}
    >
      <AuditLogView
        result={{
          items: [],
          totalItems: 0,
          totalPages: 0,
          currentPage: 1,
          pageSize: 25,
        }}
        filters={{
          page: 1,
          pageSize: 25,
          sortBy: "createdAt",
          sortDir: "desc",
          userId,
        }}
        selectedActor={selectedActor}
      />
    </TestIntlProvider>,
  );
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  currentSearch.value = "";
  server.mockImplementation(async () =>
    Response.json({ options: [ADA, ALAN], hasMore: false }),
  );
  vi.stubGlobal("fetch", server);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("user filter of the organization tab", () => {
  it.each([
    ["en", "Actor", "All"],
    ["pl", "Autor", "Wszystkie"],
  ] as const)(
    "is named by its label in %s: %s, with and without a chosen user",
    (locale, name, all) => {
      renderView(locale);
      expect(screen.getByRole("combobox", { name })).toHaveValue("");
      expect(screen.getByRole("combobox", { name })).toHaveAttribute(
        "placeholder",
        all,
      );
      cleanup();

      renderView(locale, ALAN.value, ALAN);
      expect(screen.getByRole("combobox", { name })).toHaveValue("Alan Turing");
    },
  );

  it("keeps the action filter named by its own label next to it", () => {
    renderView("en");

    expect(screen.getByRole("combobox", { name: "Action" })).not.toBe(
      screen.getByRole("combobox", { name: "Actor" }),
    );
  });

  it("shows the id of a user nobody knows, and the filter can be cleared", async () => {
    currentSearch.value = "userId=01a27925-0900-7000-8000-0000000000ff";
    const user = userEvent.setup();
    renderView("en", "01a27925-0900-7000-8000-0000000000ff");

    expect(screen.getByRole("combobox", { name: "Actor" })).toHaveValue(
      "01a27925-0900-7000-8000-0000000000ff",
    );
    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(stableRouter.push.mock.calls).toEqual([["/audit-log"]]);
  });

  it("choosing a user goes once to the first page of that user's entries", async () => {
    currentSearch.value = "page=3";
    const user = userEvent.setup();
    renderView("en");

    await user.click(screen.getByRole("combobox", { name: "Actor" }));
    await user.click(
      await screen.findByRole("option", { name: "Ada Lovelace" }),
    );

    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Actor" })).toHaveValue(
        "Ada Lovelace",
      ),
    );
    expect(stableRouter.push.mock.calls).toEqual([
      ["/audit-log?userId=01a27925-0900-7000-8000-000000000001"],
    ]);
  });

  it("Clear goes once to the first page of everybody's entries", async () => {
    currentSearch.value =
      "userId=01a27925-0900-7000-8000-000000000001&page=3&action=member.invited";
    const user = userEvent.setup();
    renderView("en", ADA.value, ADA);

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(stableRouter.push.mock.calls).toEqual([
      ["/audit-log?action=member.invited"],
    ]);
  });

  it("asks the server for users only when the list opens, and then for the typed text", async () => {
    const user = userEvent.setup();
    renderView("en", ALAN.value, ALAN);
    expect(server).not.toHaveBeenCalled();

    await user.click(screen.getByRole("combobox", { name: "Actor" }));
    expect(server.mock.calls.map(([url]) => url)).toEqual([
      "/api/audit-logs/actors",
    ]);
    await screen.findByRole("option", { name: "Ada Lovelace" });
    await user.type(screen.getByRole("combobox", { name: "Actor" }), "ada", {
      initialSelectionStart: 0,
      initialSelectionEnd: 11,
    });

    await waitFor(() =>
      expect(server.mock.calls.at(-1)?.[0]).toBe(
        "/api/audit-logs/actors?query=ada",
      ),
    );
  });
});
