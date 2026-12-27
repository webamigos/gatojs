import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../i18n/en.json";
import type { JobsOverview } from "../../contracts/jobs-admin.types";

const { mockRetryJobCommand, mockRunNowCommand, mockRun, mockToast, router } =
  vi.hoisted(() => ({
    mockToast: { success: vi.fn(), error: vi.fn() },
    mockRetryJobCommand: vi.fn(),
    mockRunNowCommand: vi.fn(),
    mockRun: vi.fn(),
    router: { refresh: vi.fn() },
  }));

vi.mock("sonner", () => ({ toast: mockToast }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../../services/commands/retry-job-command", () => ({
  retryJobCommand: (...args: unknown[]) => mockRetryJobCommand(...args),
}));
vi.mock("../../services/commands/run-now-command", () => ({
  runNowCommand: (...args: unknown[]) => mockRunNowCommand(...args),
}));
vi.mock("@/shared/components/service-mode/use-service-mode-action", () => ({
  useServiceModeAction: () => ({
    run: (command: unknown, input: unknown) => mockRun(command, input),
    dialog: null,
  }),
}));

import { JobsAdminView } from "../jobs-admin-view";

function overviewWith(overrides: Partial<JobsOverview> = {}): JobsOverview {
  return {
    redis: "ok",
    counts: {
      "jobs.alpha": {
        waiting: 11,
        active: 12,
        delayed: 13,
        failed: 14,
        completed: 15,
      },
      "jobs.beta": {
        waiting: 21,
        active: 22,
        delayed: 23,
        failed: 24,
        completed: 25,
      },
    },
    schedules: [
      {
        id: "jobs.on",
        job: "jobs.alpha",
        cron: "15 4 * * *",
        timezone: "Europe/Warsaw",
        enabled: true,
        nextRunLocal: "2026-12-05 05:15",
        nextRunUtc: "2026-12-05 04:15",
      },
      {
        id: "jobs.off",
        job: "jobs.beta",
        cron: "30 2 * * *",
        timezone: "UTC",
        enabled: false,
        nextRunLocal: null,
        nextRunUtc: null,
      },
    ],
    organizationSchedules: [
      {
        id: "jobs.org-daily",
        job: "jobs.org-report",
        cron: "0 9 * * *",
        dueNextHourCount: 4,
      },
    ],
    outbox: {
      pendingCount: 7,
      oldestPendingSeconds: 90,
      failingDispatchCount: 3,
      unknownJobCount: 2,
    },
    failedJobs: [
      {
        job: "jobs.alpha",
        jobId: "f-1",
        organizationName: "Acme",
        attempts: 3,
        failedAt: "2026-12-04T10:00:00.000Z",
        failedReason: "connection reset",
      },
    ],
    workers: {
      live: [{ id: "worker-host-1", lastBeatAt: 1_796_373_000_000 }],
      noWorkerRunning: false,
    },
    ...overrides,
  };
}

function renderView(overview: JobsOverview) {
  return render(
    <TestIntlProvider locale="en" messages={{ jobs: enMessages }}>
      <JobsAdminView overview={overview} />
    </TestIntlProvider>,
  );
}

function cellsOf(row: HTMLElement): string[] {
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent ?? "");
}

function headersOf(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole("columnheader")
    .map((header) => header.textContent ?? "");
}

function outboxValue(label: string): string | null {
  return screen.getByText(label).nextElementSibling?.textContent ?? null;
}

function deferred() {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function expectToasts({
  success = [],
  error = [],
}: {
  success?: string[];
  error?: string[];
}): void {
  expect(mockToast.success.mock.calls).toEqual(success.map((text) => [text]));
  expect(mockToast.error.mock.calls).toEqual(error.map((text) => [text]));
  expect(screen.queryByRole("status")).toBeNull();
  for (const text of [...success, ...error]) {
    expect(screen.queryByText(text)).toBeNull();
  }
}

beforeEach(() => {
  mockRetryJobCommand.mockReset();
  mockRunNowCommand.mockReset();
  mockRun.mockReset();
  mockToast.success.mockReset();
  mockToast.error.mockReset();
  mockRun.mockImplementation((command: (input: unknown) => unknown, input) =>
    command(input),
  );
  router.refresh.mockReset();
});

describe("JobsAdminView sections", () => {
  it("shows every section title", () => {
    renderView(overviewWith());

    for (const title of [
      "Queues",
      "Schedules",
      "Organization schedules",
      "Outbox",
      "Failed jobs",
      "Workers",
    ]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
  });

  it("shows the column headers of every table", () => {
    renderView(overviewWith());

    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(4);
    expect(headersOf(tables[0]!)).toEqual([
      "Job",
      "Waiting",
      "Active",
      "Delayed",
      "Failed",
      "Completed",
    ]);
    expect(headersOf(tables[1]!)).toEqual([
      "Schedule",
      "Job",
      "Cron",
      "Zone",
      "Next run (zone)",
      "Next run (UTC)",
      "Status",
      "",
    ]);
    expect(headersOf(tables[2]!)).toEqual([
      "Schedule",
      "Job",
      "Cron",
      "Organizations due in the next hour",
      "",
    ]);
    expect(headersOf(tables[3]!)).toEqual([
      "Job",
      "Organization",
      "Attempts",
      "Failed at",
      "Reason",
      "",
    ]);
  });

  it("shows one counts row per job with its five numbers", () => {
    renderView(overviewWith());

    expect(
      cellsOf(screen.getByRole("row", { name: /^jobs\.alpha 11/ })),
    ).toEqual(["jobs.alpha", "11", "12", "13", "14", "15"]);
    expect(
      cellsOf(screen.getByRole("row", { name: /^jobs\.beta 21/ })),
    ).toEqual(["jobs.beta", "21", "22", "23", "24", "25"]);
  });

  it("shows an enabled schedule row with its cells, the Enabled badge and a Run now button", () => {
    renderView(overviewWith());

    expect(cellsOf(screen.getByRole("row", { name: /^jobs\.on / }))).toEqual([
      "jobs.on",
      "jobs.alpha",
      "15 4 * * *",
      "Europe/Warsaw",
      "2026-12-05 05:15",
      "2026-12-05 04:15",
      "Enabled",
      "Run now",
    ]);
  });

  it("shows a disabled schedule row with none placeholders and the Disabled badge", () => {
    renderView(overviewWith());

    expect(cellsOf(screen.getByRole("row", { name: /^jobs\.off / }))).toEqual([
      "jobs.off",
      "jobs.beta",
      "30 2 * * *",
      "UTC",
      "none",
      "none",
      "Disabled",
      "",
    ]);
  });

  it("shows organization schedules with the number of organizations due", () => {
    renderView(overviewWith());

    expect(
      cellsOf(screen.getByRole("row", { name: /^jobs\.org-daily / })).slice(
        0,
        4,
      ),
    ).toEqual(["jobs.org-daily", "jobs.org-report", "0 9 * * *", "4"]);
  });

  it("hides the organization schedules section when there are none", () => {
    renderView(overviewWith({ organizationSchedules: [] }));

    expect(screen.queryByText("Organization schedules")).toBeNull();
    expect(screen.getAllByRole("table")).toHaveLength(3);
  });

  it("shows the outbox labels with their values", () => {
    renderView(overviewWith());

    expect(outboxValue("Pending")).toBe("7");
    expect(outboxValue("Oldest pending (seconds)")).toBe("90");
    expect(outboxValue("Failing dispatch")).toBe("3");
    expect(outboxValue("Unknown job")).toBe("2");
  });

  it("shows an oldest pending age of zero as 0, not as none", () => {
    renderView(
      overviewWith({
        outbox: {
          pendingCount: 1,
          oldestPendingSeconds: 0,
          failingDispatchCount: 0,
          unknownJobCount: 0,
        },
      }),
    );

    expect(outboxValue("Oldest pending (seconds)")).toBe("0");
  });

  it("shows a missing oldest pending age as none", () => {
    renderView(
      overviewWith({
        outbox: {
          pendingCount: 0,
          oldestPendingSeconds: null,
          failingDispatchCount: 0,
          unknownJobCount: 0,
        },
      }),
    );

    expect(outboxValue("Oldest pending (seconds)")).toBe("none");
  });

  it("shows a failed job row with organization, attempts, time and reason", () => {
    renderView(overviewWith());

    expect(
      cellsOf(screen.getByRole("row", { name: /^jobs\.alpha Acme/ })),
    ).toEqual([
      "jobs.alpha",
      "Acme",
      "3",
      "2026-12-04T10:00:00.000Z",
      "connection reset",
      "Retry",
    ]);
  });

  it("shows none for a missing organization name and a missing failure time", () => {
    renderView(
      overviewWith({
        failedJobs: [
          {
            job: "jobs.beta",
            jobId: "f-2",
            organizationName: null,
            attempts: 1,
            failedAt: null,
            failedReason: "boom",
          },
        ],
      }),
    );

    expect(
      cellsOf(screen.getByRole("row", { name: /^jobs\.beta none/ })),
    ).toEqual(["jobs.beta", "none", "1", "none", "boom", "Retry"]);
  });

  it("shows the empty state instead of a table when nothing failed", () => {
    renderView(overviewWith({ failedJobs: [] }));

    expect(screen.getByText("No failed jobs")).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(3);
  });

  it("shows the live workers with their last beat", () => {
    renderView(overviewWith());

    expect(screen.getByRole("listitem")).toHaveTextContent(
      "worker-host-1 (last beat 2026-12-04T08:30:00.000Z)",
    );
    expect(screen.queryByText("No live workers")).toBeNull();
  });

  it("shows the empty state when no worker is live", () => {
    renderView(overviewWith({ workers: { live: [], noWorkerRunning: true } }));

    expect(screen.getByText("No live workers")).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).toBeNull();
  });
});

describe("JobsAdminView action column of the schedules", () => {
  it.each([
    ["app-wide", /^jobs\.on /, 1],
    ["disabled app-wide", /^jobs\.off /, 1],
    ["organization", /^jobs\.org-daily /, 2],
  ])(
    "keeps the last cell of the %s schedule at the right edge, over the cells that scroll",
    (_label, rowName, tableIndex) => {
      renderView(overviewWith());

      const cells = within(
        screen.getByRole("row", { name: rowName }),
      ).getAllByRole("cell");
      const headers = within(
        screen.getAllByRole("table")[tableIndex]!,
      ).getAllByRole("columnheader");

      expect(cells.at(-1)).toHaveClass(
        "sticky",
        "right-0",
        "z-10",
        "bg-card",
        "[tr:hover>&]:bg-[color-mix(in_srgb,var(--muted)_50%,var(--card))]",
      );
      expect(headers.at(-1)).toHaveClass(
        "sticky",
        "right-0",
        "z-10",
        "bg-muted",
      );
      expect(
        [...cells.slice(0, -1), ...headers.slice(0, -1)].filter((cell) =>
          cell.classList.contains("sticky"),
        ),
      ).toEqual([]);
    },
  );
});

describe("JobsAdminView polling", () => {
  it("refreshes the router on the polling cadence", () => {
    vi.useFakeTimers();
    try {
      renderView(overviewWith());

      act(() => {
        vi.advanceTimersByTime(4999);
      });
      expect(router.refresh).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(router.refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("JobsAdminView actions", () => {
  it("shows no message before any action", () => {
    renderView(overviewWith());

    expectToasts({});
  });

  it("shows the retried message in a toast and refreshes exactly once after a successful retry", async () => {
    mockRetryJobCommand.mockResolvedValue({ success: true, data: {} });
    renderView(overviewWith());

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expectToasts({ success: ["Job queued for retry"] });
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("shows the triggered message in a toast after a successful run now", async () => {
    mockRunNowCommand.mockResolvedValue({ success: true, data: {} });
    renderView(overviewWith());

    await userEvent.click(screen.getByRole("button", { name: "Run now" }));

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expectToasts({ success: ["Schedule enqueued"] });
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Retry", "The job is no longer failed", () => mockRetryJobCommand],
    ["Run now", "The schedule is disabled", () => mockRunNowCommand],
  ])(
    "shows the refusal of %s in an error toast and refreshes once",
    async (buttonName, error, command) => {
      command().mockResolvedValue({ success: false, error });
      renderView(overviewWith());

      await userEvent.click(screen.getByRole("button", { name: buttonName }));

      await waitFor(() => expect(router.refresh).toHaveBeenCalled());
      expectToasts({ error: [error] });
      expect(router.refresh).toHaveBeenCalledTimes(1);
    },
  );

  it("says that the action failed when a refusal carries no text", async () => {
    mockRetryJobCommand.mockResolvedValue({ success: false });
    renderView(overviewWith());

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expectToasts({ error: ["The action failed. Try again."] });
  });

  it("disables both action buttons while a command is pending and re-enables them afterwards", async () => {
    const pending = deferred();
    mockRetryJobCommand.mockReturnValue(pending.promise);
    renderView(overviewWith());
    const retry = screen.getByRole("button", { name: "Retry" });
    const runNow = screen.getByRole("button", { name: "Run now" });
    expect(retry).toBeEnabled();
    expect(runNow).toBeEnabled();

    await userEvent.click(retry);

    await waitFor(() => expect(retry).toBeDisabled());
    expect(runNow).toBeDisabled();
    await act(async () => {
      pending.resolve({ success: true, data: {} });
    });
    await waitFor(() => expect(retry).toBeEnabled());
    expect(runNow).toBeEnabled();
  });

  it("shows no message and does not refresh when the confirmation was cancelled", async () => {
    mockRun.mockResolvedValue(null);
    renderView(overviewWith());

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(mockRun).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled(),
    );
    expectToasts({});
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("passes the retry command and its input through the service mode action", async () => {
    mockRun.mockResolvedValue(null);
    renderView(overviewWith());

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => expect(mockRun).toHaveBeenCalledTimes(1));
    expect(mockRun.mock.calls[0]?.[1]).toEqual({
      job: "jobs.alpha",
      jobId: "f-1",
    });
  });
});

describe("JobsAdminView rejected actions", () => {
  it.each([
    ["Retry", "Retry", () => mockRetryJobCommand],
    ["Run now", "Run now", () => mockRunNowCommand],
  ])(
    "shows the failure message, skips the refresh and re-enables the button when %s rejects",
    async (_label, buttonName, command) => {
      command().mockRejectedValue(new Error("network down"));
      renderView(overviewWith());
      const button = screen.getByRole("button", { name: buttonName });

      await userEvent.click(button);

      await waitFor(() => expect(command()).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(button).toBeEnabled());
      expectToasts({ error: ["The action failed. Try again."] });
      expect(router.refresh).not.toHaveBeenCalled();
    },
  );

  it("shows one toast for each of two actions, the failed and the successful one", async () => {
    mockRetryJobCommand
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce({ success: true, data: {} });
    renderView(overviewWith());
    const retry = screen.getByRole("button", { name: "Retry" });

    await userEvent.click(retry);
    await waitFor(() => expect(mockRetryJobCommand).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(retry).toBeEnabled());
    await userEvent.click(retry);

    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expectToasts({
      success: ["Job queued for retry"],
      error: ["The action failed. Try again."],
    });
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
