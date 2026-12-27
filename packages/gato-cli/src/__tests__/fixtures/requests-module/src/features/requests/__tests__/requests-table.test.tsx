import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import type { ArchivedRecord } from "@/shared/lib/archive/archive.schemas";
import type { OperationResult } from "@/shared/types/common";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";

type Command = (
  input: unknown,
  confirmation?: unknown,
) => Promise<OperationResult<ArchivedRecord>>;

const { archive, restore, router, toast, current } = vi.hoisted(() => ({
  archive: vi.fn(),
  restore: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
  current: { params: new URLSearchParams() },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => current.params,
}));
vi.mock("@/i18n/routing", async () => ({
  ...(await import("./next-fixture")).routingForPages,
  useRouter: () => router,
}));
vi.mock("../services/commands/archive-request-command", () => ({
  archiveRequestCommand: archive,
}));
vi.mock("../services/commands/restore-request-command", () => ({
  restoreRequestCommand: restore,
}));
vi.mock("../services/commands/transition-request-command", () => ({
  transitionRequestCommand: vi.fn(),
}));

import { RequestsTable } from "../components/requests-table";
import type { RequestRow } from "../contracts/request.types";
import { messages } from "./next-fixture";

const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000000a";
const LONG_REASON = "x".repeat(1000);

const DESK: RequestRow = {
  id: "0190a000-0000-7000-8000-000000000001",
  number: "REQ/1/01/2027",
  title: "Desk",
  createdAt: new Date("2027-01-04T10:00:00.000Z"),
  status: "draft",
  statusView: { label: "Draft", badge: "outline" },
  transitions: [],
  archiveReason: null,
  openItems: 0,
};

const LAMP: RequestRow = {
  ...DESK,
  id: "0190a000-0000-7000-8000-000000000002",
  number: "REQ/2/01/2027",
  title: "Lamp",
};

const CHAIR: RequestRow = {
  ...DESK,
  id: "0190a000-0000-7000-8000-000000000003",
  number: "REQ/3/01/2027",
  title: "Chair",
};

interface ListOptions {
  archived?: boolean;
  search?: string;
  canArchive?: boolean;
  serviceMode?: boolean;
  afterRefresh?: RequestRow[];
}

function List({
  rows,
  archived = false,
  search,
  canArchive = true,
  afterRefresh = rows,
}: ListOptions & { rows: RequestRow[] }) {
  const [items, setItems] = useState(rows);
  router.refresh.mockImplementation(() => setItems(afterRefresh));
  return (
    <RequestsTable
      result={{
        items,
        totalItems: items.length,
        totalPages: 1,
        currentPage: 1,
        pageSize: 25,
      }}
      filters={{
        page: 1,
        pageSize: 25,
        search,
        sortBy: "createdAt",
        sortDir: "desc",
        archived,
      }}
      canArchive={canArchive}
    />
  );
}

function openList(
  rows: RequestRow[],
  { serviceMode = false, ...options }: ListOptions = {},
) {
  render(
    <TestIntlProvider locale="en" timeZone="UTC" messages={messages}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId={ORGANIZATION_ID}
        organizationName="Acme"
      >
        <List rows={rows} {...options} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
  return userEvent.setup();
}

type User = ReturnType<typeof openList>;

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function row(title: string) {
  return within(screen.getByRole("row", { name: new RegExp(title) }));
}

function classesUpToTheCell(element: HTMLElement): string {
  const classes: string[] = [];
  let shown: HTMLElement | null = element;
  while (shown !== null && shown.tagName !== "TR") {
    classes.push(shown.className);
    shown = shown.parentElement;
  }
  return classes.join(" ");
}

async function archiveWith(
  user: User,
  number: string,
  reason: string,
): Promise<void> {
  await user.click(button(`Archive: ${number}`));
  const dialog = within(
    await screen.findByRole("dialog", { name: "Archive this record?" }),
  );
  await user.type(dialog.getByRole("textbox", { name: /^Reason/ }), reason);
  await user.click(dialog.getByRole("button", { name: "Archive" }));
}

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
  current.params = new URLSearchParams();
  vi.mocked(archive as Command).mockResolvedValue({ success: true });
  vi.mocked(restore as Command).mockResolvedValue({ success: true });
});

afterEach(() => {
  stopFocusing();
  router.refresh.mockReset();
});

describe("the reason in the list of requests", () => {
  it("has a column in the archived view, with a dash for none", () => {
    openList([{ ...DESK, archiveReason: "Duplicate" }, LAMP], {
      archived: true,
    });

    expect(
      screen.getByRole("columnheader", { name: "Reason" }),
    ).toBeInTheDocument();
    expect(
      row("Desk").getByRole("cell", { name: "Duplicate" }),
    ).toBeInTheDocument();
    expect(row("Lamp").getByRole("cell", { name: "–" })).toBeInTheDocument();
  });

  it("has no column in the view of active requests", () => {
    openList([{ ...DESK, archiveReason: "Duplicate" }]);

    expect(screen.queryByRole("columnheader", { name: "Reason" })).toBeNull();
    expect(screen.queryByText("Duplicate")).toBeNull();
  });

  it("is shown as text when it looks like HTML", () => {
    openList([{ ...DESK, archiveReason: "<b>x</b>" }], { archived: true });

    expect(screen.getByText("<b>x</b>")).toBeInTheDocument();
    expect(screen.queryByText("x")).toBeNull();
  });

  it("wraps when it is long and has a largest width", () => {
    openList([{ ...DESK, archiveReason: LONG_REASON }], { archived: true });

    const classes = classesUpToTheCell(screen.getByText(LONG_REASON));

    expect(classes).toMatch(/(^|\s)(wrap-anywhere|break-all)(\s|$)/);
    expect(classes).toMatch(
      /(^|\s)whitespace-(normal|pre-line|pre-wrap|break-spaces)(\s|$)/,
    );
    expect(classes).toMatch(/(^|\s)max-w-/);
  });
});

describe("the search of the list of requests", () => {
  it.each([
    [false, "Search by number or title"],
    [true, "Search by number, title or reason"],
  ])("with archived=%s is named %s", (archived, label) => {
    openList([DESK], { archived });

    expect(screen.getByRole("searchbox").getAttribute("aria-label")).toBe(
      label,
    );
  });
});

describe("the filter above the list of requests", () => {
  it("opens the archive on its first page and keeps the search", async () => {
    current.params = new URLSearchParams("search=desk&page=2");
    const user = openList([DESK], { search: "desk" });
    expect(button("Active")).toHaveAttribute("aria-pressed", "true");

    await user.click(button("Archived"));

    expect(router.push.mock.calls).toEqual([
      ["/requests?search=desk&archived=true"],
    ]);
  });

  it("goes back to active requests", async () => {
    current.params = new URLSearchParams("archived=true");
    const user = openList([DESK], { archived: true });
    expect(button("Archived")).toHaveAttribute("aria-pressed", "true");

    await user.click(button("Active"));

    expect(router.push.mock.calls).toEqual([["/requests"]]);
  });

  it("is there when every request is archived", () => {
    openList([]);

    expect(button("Archived")).toBeEnabled();
  });

  it("is there when the archive is empty, which does not say that there are no requests", () => {
    openList([], { archived: true });

    expect(button("Active")).toBeEnabled();
    expect(screen.queryByText("No requests yet")).toBeNull();
  });
});

describe("the archive button of a request", () => {
  it("asks for an optional reason and sends it", async () => {
    const user = openList([DESK]);

    await archiveWith(user, "REQ/1/01/2027", "Duplicate");

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Archived"]]),
    );
    expect(archive.mock.calls).toStrictEqual([
      [
        {
          recordId: "0190a000-0000-7000-8000-000000000001",
          reason: "Duplicate",
        },
      ],
    ]);
    expect(restore).not.toHaveBeenCalled();
  });

  it("does not mark the reason as required", async () => {
    const user = openList([DESK]);

    await user.click(button("Archive: REQ/1/01/2027"));

    expect(
      await screen.findByRole("textbox", { name: /^Reason/ }),
    ).not.toHaveAttribute("aria-required", "true");
  });

  it.each([
    [3, "3 open items are archived too"],
    [0, "The record disappears from the lists. You can restore it later."],
  ])("with %i open items says: %s", async (openItems, text) => {
    const user = openList([{ ...DESK, openItems }]);

    await user.click(button("Archive: REQ/1/01/2027"));

    expect(
      await screen.findByRole("dialog", { name: "Archive this record?" }),
    ).toHaveAccessibleDescription(expect.stringContaining(text));
  });

  it("asks for the service mode after the reason", async () => {
    const user = openList([DESK], { serviceMode: true });
    await archiveWith(user, "REQ/1/01/2027", "Duplicate");
    const serviceMode = await screen.findByRole("alertdialog", {
      name: "Service mode",
    });
    expect(archive).not.toHaveBeenCalled();

    await user.click(
      within(serviceMode).getByRole("button", { name: "Change" }),
    );

    await waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    expect(archive.mock.calls[0]?.[1]).toEqual({
      serviceModeConfirmed: true,
      organizationId: "0190a000-0000-7000-8000-00000000000a",
    });
  });

  it("is only in the view of active requests, and Restore only in the archive", () => {
    openList([DESK], { archived: true });

    expect(button("Restore: REQ/1/01/2027")).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Archive:/ })).toBeNull();
  });

  it("has no Restore next to it", () => {
    openList([DESK]);

    expect(button("Archive: REQ/1/01/2027")).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Restore/ })).toBeNull();
  });

  it.each([false, true])(
    "is not there without the permission, with archived=%s",
    (archived) => {
      openList([DESK], { archived, canArchive: false });

      expect(row("Desk").getByText("Desk")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /^(Archive|Restore):/ }),
      ).toBeNull();
    },
  );
});

describe("the focus after a request left the list", () => {
  it("is on Archive of the next request", async () => {
    const user = openList([DESK, LAMP, CHAIR], {
      afterRefresh: [DESK, CHAIR],
    });

    await archiveWith(user, "REQ/2/01/2027", "Duplicate");

    await waitFor(() => expect(screen.queryByText("Lamp")).toBeNull());
    await expectFocusToSettleOn(() => button("Archive: REQ/3/01/2027"));
  });

  it("is on Restore of the next request", async () => {
    const user = openList([DESK, LAMP, CHAIR], {
      archived: true,
      afterRefresh: [DESK, CHAIR],
    });

    await user.click(button("Restore: REQ/2/01/2027"));

    await waitFor(() =>
      expect(toast.success.mock.calls).toEqual([["Restored"]]),
    );
    expect(restore.mock.calls).toStrictEqual([
      [{ recordId: "0190a000-0000-7000-8000-000000000002" }],
    ]);
    await waitFor(() => expect(screen.queryByText("Lamp")).toBeNull());
    await expectFocusToSettleOn(() => button("Restore: REQ/3/01/2027"));
  });

  it.each([false, true])(
    "stays on the page when it was the only one, with archived=%s",
    async (archived) => {
      const user = openList([DESK], { archived, afterRefresh: [] });

      if (archived) {
        await user.click(button("Restore: REQ/1/01/2027"));
      } else {
        await archiveWith(user, "REQ/1/01/2027", "Duplicate");
      }

      await waitFor(() => expect(screen.queryByText("Desk")).toBeNull());
      await waitFor(() => expect(document.body).not.toHaveFocus());
      const focused = document.activeElement as HTMLElement;
      await expectFocusToSettleOn(() => focused);
    },
  );
});
