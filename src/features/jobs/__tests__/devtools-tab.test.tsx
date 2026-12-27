import { render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import coreEnMessages from "@/app/messages/en.json";
import corePlMessages from "@/app/messages/pl.json";
import devtoolsEnMessages from "@/features/devtools/client/messages/en.json";
import devtoolsPlMessages from "@/features/devtools/client/messages/pl.json";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { TestIntlProvider } from "@/test/intl";
import jobsEnMessages from "../i18n/en.json";
import jobsPlMessages from "../i18n/pl.json";

const mocks = vi.hoisted(() => ({
  devtoolsJobsOverview: vi.fn(),
  run: vi.fn(),
  dialog: { value: null as unknown },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/pl/dashboard",
}));
vi.mock("../services/commands/devtools-overview", () => ({
  devtoolsJobsOverview: mocks.devtoolsJobsOverview,
}));
vi.mock("@/shared/components/service-mode/use-service-mode-action", () => ({
  useServiceModeAction: () => ({
    run: mocks.run,
    dialog: mocks.dialog.value,
    requestConfirmation: async () => null,
  }),
}));

import DevtoolsJobsTab from "../devtools-tab";

const WORKERS = {
  live: [{ id: "worker-1", lastBeatAt: 1 }],
  noWorkerRunning: false,
};

const COUNTS_OK = {
  "jobs.outbox-prune": {
    waiting: 3,
    active: 5,
    delayed: 11,
    failed: 7,
    completed: 13,
  },
  "jobs.purge-organization": {
    waiting: 0,
    active: 0,
    delayed: 0,
    failed: 0,
    completed: 0,
  },
};

function enqueueEntry(
  seq: number,
  data: {
    job: string;
    organizationId: string | null;
    via: "outbox" | "direct";
    deduplicationId: string | null;
  },
): DevtoolsEntry {
  return {
    seq,
    at: "2026-12-12T10:00:00.000Z",
    session: "s1",
    requestId: "r1",
    page: "/pl/dashboard",
    kind: "jobs.enqueue",
    module: "jobs",
    durationMs: null,
    data,
  };
}

const ENTRIES: DevtoolsEntry[] = [
  enqueueEntry(1, {
    job: "jobs.fixture-report",
    organizationId: "org-alpha",
    via: "outbox",
    deduplicationId: "report-42",
  }),
  enqueueEntry(2, {
    job: "jobs.fixture-digest",
    organizationId: "org-beta",
    via: "direct",
    deduplicationId: null,
  }),
];

function overviewOk() {
  return { success: true, data: { counts: COUNTS_OK, workers: WORKERS } };
}

function mountTab(
  entries: DevtoolsEntry[],
  locale: "en" | "pl" = "en",
): ReturnType<typeof render> {
  const messages =
    locale === "en"
      ? {
          ...coreEnMessages,
          ...devtoolsEnMessages,
          jobs: jobsEnMessages,
        }
      : {
          ...corePlMessages,
          ...devtoolsPlMessages,
          jobs: jobsPlMessages,
        };
  const tab: ReactElement = (
    <DevtoolsJobsTab entries={entries} snapshot={null} />
  );
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      {tab}
    </TestIntlProvider>,
  );
}

function runThroughCommand(): void {
  mocks.run.mockImplementation(
    (
      command: (input: unknown, confirmation?: unknown) => Promise<unknown>,
      input: unknown,
    ) => command(input),
  );
}

afterEach(() => {
  mocks.devtoolsJobsOverview.mockReset();
  mocks.run.mockReset();
  mocks.dialog.value = null;
});

function cellOf(rowName: RegExp, column: RegExp): string {
  const row = screen.getByRole("row", { name: rowName });
  const table = row.closest("table");
  const headers = within(table as HTMLElement).getAllByRole("columnheader");
  const index = headers.findIndex((header) =>
    column.test(header.textContent ?? ""),
  );
  expect(index).toBeGreaterThanOrEqual(0);
  return row.children[index]?.textContent ?? "";
}

describe("jobs tab enqueues", () => {
  it("lists each enqueue of the page with its job, organization, path and job key", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab(ENTRIES);

    expect(await screen.findByText("jobs.fixture-report")).toBeTruthy();
    expect(screen.getByText("jobs.fixture-digest")).toBeTruthy();
    expect(screen.getByText(/org-alpha/)).toBeTruthy();
    expect(screen.getByText(/org-beta/)).toBeTruthy();
    expect(screen.getByText(/report-42/)).toBeTruthy();
    expect(screen.getAllByText(/outbox/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/direct/i).length).toBeGreaterThan(0);
  });

  it("shows the enqueue list while the counts are still loading", () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockReturnValue(new Promise(() => undefined));

    mountTab(ENTRIES);

    expect(screen.getByText("jobs.fixture-report")).toBeTruthy();
    expect(screen.getByText("jobs.fixture-digest")).toBeTruthy();
  });

  it("links to the jobs admin page", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab([]);

    await screen.findByText("jobs.outbox-prune");
    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href") ?? "");
    expect(hrefs.some((href) => /\/admin\/jobs$/.test(href))).toBe(true);
  });
});

describe("jobs tab queue counts", () => {
  it("shows waiting, active and failed counts per queue as numbers", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab([]);

    await screen.findByText("jobs.outbox-prune");
    expect(cellOf(/jobs\.outbox-prune/, /^waiting$/i)).toBe("3");
    expect(cellOf(/jobs\.outbox-prune/, /^active$/i)).toBe("5");
    expect(cellOf(/jobs\.outbox-prune/, /^failed$/i)).toBe("7");
    expect(cellOf(/jobs\.purge-organization/, /^waiting$/i)).toBe("0");
  });

  it("loads the counts through the service-mode runner, not by calling the action directly", async () => {
    mocks.run.mockResolvedValue(overviewOk());

    mountTab([]);

    expect(await screen.findByText("jobs.outbox-prune")).toBeTruthy();
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.devtoolsJobsOverview).not.toHaveBeenCalled();
  });

  it("renders the service-mode confirmation dialog the runner provides", async () => {
    mocks.dialog.value = <div role="dialog">confirm-service-mode-change</div>;
    mocks.run.mockReturnValue(new Promise(() => undefined));

    mountTab([]);

    expect(await screen.findByText("confirm-service-mode-change")).toBeTruthy();
  });

  it("shows no alert when Redis answered", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab([]);

    await screen.findByText("jobs.outbox-prune");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("jobs tab unavailable states", () => {
  it("shows the unavailable alert when no queue answers and keeps the enqueue list", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue({
      success: true,
      data: { counts: {}, workers: { live: [], noWorkerRunning: true } },
    });

    mountTab(ENTRIES);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("jobs.fixture-report")).toBeTruthy();
    expect(screen.getByText("jobs.fixture-digest")).toBeTruthy();
    expect(screen.queryByText("jobs.outbox-prune")).toBeNull();
  });

  it("shows an alert when the action fails and keeps the enqueue list", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue({
      success: false,
      code: "jobs.devtools-overview-failed",
      error: "jobs.devtools-overview-failed",
    });

    mountTab(ENTRIES);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("jobs.fixture-report")).toBeTruthy();
  });

  it("shows an alert when the action throws and keeps the enqueue list", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockRejectedValue(new Error("network down"));

    mountTab(ENTRIES);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("jobs.fixture-digest")).toBeTruthy();
  });

  it("keeps the enqueue list when the service-mode dialog is cancelled", async () => {
    mocks.run.mockResolvedValue(null);

    mountTab(ENTRIES);

    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    expect(screen.getByText("jobs.fixture-report")).toBeTruthy();
    expect(screen.queryByText("jobs.outbox-prune")).toBeNull();
  });

  it("shows neither an alert nor a counts table when the service-mode dialog is cancelled", async () => {
    mocks.run.mockResolvedValue(null);

    mountTab(ENTRIES);

    await waitFor(() => expect(mocks.run).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Waiting" })).toBeNull();
    expect(screen.getByText("jobs.fixture-report")).toBeTruthy();
  });
});

describe("jobs tab texts", () => {
  it.each([
    [
      "en",
      "Enqueued jobs",
      "Work done by the worker is not shown here. Look at the worker's terminal.",
    ],
    [
      "pl",
      "Zadania dodane do kolejki",
      "Pracy wykonanej przez workera tu nie widać. Zobacz terminal workera.",
    ],
  ] as const)(
    "names the list in %s and says where the work of the worker is, with and without entries",
    async (locale, heading, worker) => {
      runThroughCommand();
      mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

      const { unmount } = mountTab(ENTRIES, locale);
      await screen.findByText("jobs.outbox-prune");

      expect(screen.getByRole("heading", { name: heading })).toBeTruthy();
      expect(screen.getByText(worker)).toBeTruthy();

      unmount();
      mountTab([], locale);
      await screen.findByText("jobs.outbox-prune");

      expect(screen.getByText(worker)).toBeTruthy();
    },
  );
});

describe("jobs tab empty and missing values", () => {
  it("says no jobs were enqueued when the page has no enqueues", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab([]);

    expect(await screen.findByText("No jobs enqueued")).toBeTruthy();
  });

  it("says none for a missing organization and job key in English", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab([
      enqueueEntry(3, {
        job: "jobs.system-sweep",
        organizationId: null,
        via: "direct",
        deduplicationId: null,
      }),
    ]);

    const row = await screen.findByRole("row", { name: /jobs\.system-sweep/ });
    expect(row.children[1]?.textContent).toBe("none");
    expect(row.children[3]?.textContent).toBe("none");
  });

  it("says brak for a missing organization and job key in Polish", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab(
      [
        enqueueEntry(3, {
          job: "jobs.system-sweep",
          organizationId: null,
          via: "direct",
          deduplicationId: null,
        }),
      ],
      "pl",
    );

    const row = await screen.findByRole("row", { name: /jobs\.system-sweep/ });
    expect(row.children[1]?.textContent).toBe("brak");
    expect(row.children[3]?.textContent).toBe("brak");
  });
});

describe("jobs tab admin link", () => {
  it("links to /admin/jobs without a prefix in the default locale", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab([], "pl");

    await screen.findByText("jobs.outbox-prune");
    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/admin/jobs");
  });

  it("links to /en/admin/jobs in English", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab([], "en");

    await screen.findByText("jobs.outbox-prune");
    const hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/en/admin/jobs");
  });
});

describe("jobs tab in Polish", () => {
  it("renders the enqueue list and the counts with the Polish messages", async () => {
    runThroughCommand();
    mocks.devtoolsJobsOverview.mockResolvedValue(overviewOk());

    mountTab(ENTRIES, "pl");

    expect(await screen.findByText("jobs.outbox-prune")).toBeTruthy();
    expect(screen.getByText("jobs.fixture-report")).toBeTruthy();
    expect(cellOf(/jobs\.outbox-prune/, /^oczekujące$/i)).toBe("3");
  });
});
