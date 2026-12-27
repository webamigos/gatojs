import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEnMessages from "@/app/messages/en.json";
import enMessages from "../../i18n/en.json";
import type { JobsOverview } from "../../contracts/jobs-admin.types";

const { mockRetryJobCommand, mockRunNowCommand, mockRefresh, mockToast } =
  vi.hoisted(() => ({
    mockToast: { success: vi.fn(), error: vi.fn() },
    mockRetryJobCommand: vi.fn(),
    mockRunNowCommand: vi.fn(),
    mockRefresh: vi.fn(),
  }));

vi.mock("sonner", () => ({ toast: mockToast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
vi.mock("../../services/commands/retry-job-command", () => ({
  retryJobCommand: (...args: unknown[]) => mockRetryJobCommand(...args),
}));
vi.mock("../../services/commands/run-now-command", () => ({
  runNowCommand: (...args: unknown[]) => mockRunNowCommand(...args),
}));

import { JobsAdminView } from "../jobs-admin-view";

const NO_WORKER_TEXT =
  "No worker is running: jobs are queued but nothing processes them";

function overviewWith(overrides: Partial<JobsOverview> = {}): JobsOverview {
  return {
    redis: "ok",
    counts: {
      "jobs.outbox-prune": {
        waiting: 2,
        active: 0,
        delayed: 0,
        failed: 1,
        completed: 5,
      },
    },
    schedules: [
      {
        id: "jobs.outbox-prune-daily",
        job: "jobs.outbox-prune",
        cron: "15 4 * * *",
        timezone: "Europe/Warsaw",
        enabled: true,
        nextRunLocal: "2026-12-05 05:15",
        nextRunUtc: "2026-12-05 04:15",
      },
      {
        id: "jobs.fixture-off",
        job: "jobs.outbox-prune",
        cron: "30 2 * * *",
        timezone: "UTC",
        enabled: false,
        nextRunLocal: null,
        nextRunUtc: null,
      },
    ],
    organizationSchedules: [
      {
        id: "jobs.org-report-daily",
        job: "jobs.org-report",
        cron: "0 9 * * *",
        dueNextHourCount: 2,
      },
    ],
    outbox: {
      pendingCount: 7,
      oldestPendingSeconds: 90,
      failingDispatchCount: 1,
      unknownJobCount: 0,
    },
    failedJobs: [
      {
        job: "jobs.outbox-prune",
        jobId: "f-1",
        organizationName: "Acme",
        attempts: 3,
        failedAt: "2026-12-04T10:00:00.000Z",
        failedReason: "connection reset by peer",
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
    <TestIntlProvider
      locale="en"
      messages={{ serviceMode: coreEnMessages.serviceMode, jobs: enMessages }}
    >
      <JobsAdminView overview={overview} />
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  mockRetryJobCommand.mockReset();
  mockRunNowCommand.mockReset();
  mockRefresh.mockReset();
  mockToast.success.mockReset();
  mockToast.error.mockReset();
});

describe("JobsAdminView messages", () => {
  it("renders with the service mode namespace loaded and writes nothing to stderr", () => {
    const stderr = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    renderView(overviewWith({ workers: { live: [], noWorkerRunning: true } }));

    expect(screen.getByText(NO_WORKER_TEXT)).toBeInTheDocument();
    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });
});

describe("JobsAdminView alerts", () => {
  it("shows the no worker alert when no worker is running", () => {
    renderView(overviewWith({ workers: { live: [], noWorkerRunning: true } }));

    expect(screen.getByText(NO_WORKER_TEXT)).toBeInTheDocument();
  });

  it("does not show the no worker alert when a worker is live", () => {
    renderView(overviewWith());

    expect(screen.queryByText(NO_WORKER_TEXT)).not.toBeInTheDocument();
  });

  it("shows no alert at all when Redis is reachable and a worker is live", () => {
    renderView(overviewWith());

    expect(screen.queryAllByRole("alert")).toEqual([]);
  });

  it("shows a Redis alert when Redis is unreachable", () => {
    renderView(
      overviewWith({
        redis: "unreachable",
        counts: {},
        failedJobs: [],
        workers: { live: [], noWorkerRunning: true },
      }),
    );

    const alertTexts = screen
      .getAllByRole("alert")
      .map((element) => element.textContent ?? "");
    expect(alertTexts.some((text) => /redis/i.test(text))).toBe(true);
  });

  it("does not show a Redis alert when Redis is reachable but no worker runs", () => {
    renderView(overviewWith({ workers: { live: [], noWorkerRunning: true } }));

    const alertTexts = screen
      .getAllByRole("alert")
      .map((element) => element.textContent ?? "");
    expect(alertTexts.some((text) => /redis/i.test(text))).toBe(false);
  });
});

describe("JobsAdminView content", () => {
  it("shows the failed job's organization name, attempts and reason", () => {
    renderView(overviewWith());

    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.getByText("connection reset by peer")).toBeInTheDocument();
    expect(screen.getByText(/\b3\b/)).toBeInTheDocument();
  });

  it("shows each schedule's cron, zone and the next run in the zone and in UTC", () => {
    renderView(overviewWith());

    expect(screen.getByText("15 4 * * *")).toBeInTheDocument();
    expect(screen.getByText("Europe/Warsaw")).toBeInTheDocument();
    expect(screen.getByText("2026-12-05 05:15")).toBeInTheDocument();
    expect(screen.getByText("2026-12-05 04:15")).toBeInTheDocument();
  });

  it("shows organization schedules with their cron", () => {
    renderView(overviewWith());

    expect(screen.getByText("jobs.org-report-daily")).toBeInTheDocument();
    expect(screen.getByText("0 9 * * *")).toBeInTheDocument();
  });

  it("shows the live worker id", () => {
    renderView(overviewWith());

    expect(screen.getByText(/worker-host-1/)).toBeInTheDocument();
  });
});

describe("JobsAdminView retry", () => {
  it("has one Retry button per failed job", () => {
    renderView(overviewWith());

    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
  });

  it("has no Retry button when nothing failed", () => {
    renderView(overviewWith({ failedJobs: [] }));

    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("clicking Retry calls retryJobCommand once with the job and job id and shows the returned message", async () => {
    mockRetryJobCommand.mockResolvedValue({
      success: false,
      error: "Job is no longer failed",
    });
    const user = userEvent.setup();
    renderView(overviewWith());

    await user.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(mockToast.error.mock.calls).toEqual([["Job is no longer failed"]]),
    );
    expect(mockRetryJobCommand).toHaveBeenCalledTimes(1);
    expect(mockRetryJobCommand.mock.calls[0]).toEqual([
      { job: "jobs.outbox-prune", jobId: "f-1" },
    ]);
    expect(mockRunNowCommand).not.toHaveBeenCalled();
  });
});

describe("JobsAdminView failed commands with an error code", () => {
  it("shows the translated error text of a failed retry, not the code", async () => {
    mockRetryJobCommand.mockResolvedValue({
      success: false,
      code: "jobs.retry-failed",
      error: "Could not retry the job",
    });
    const user = userEvent.setup();
    renderView(overviewWith());

    await user.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(mockToast.error.mock.calls).toEqual([["Could not retry the job"]]),
    );
  });

  it("shows the translated error text of a failed run now, not the code", async () => {
    mockRunNowCommand.mockResolvedValue({
      success: false,
      code: "jobs.run-now-failed",
      error: "Could not run the schedule",
    });
    const user = userEvent.setup();
    renderView(overviewWith());

    await user.click(screen.getByRole("button", { name: "Run now" }));

    await waitFor(() =>
      expect(mockToast.error.mock.calls).toEqual([
        ["Could not run the schedule"],
      ]),
    );
  });
});

describe("JobsAdminView run now", () => {
  it("has a Run now button for the enabled schedule only, and none with that name for a disabled or organization schedule", () => {
    renderView(overviewWith());

    expect(screen.getAllByRole("button", { name: "Run now" })).toHaveLength(1);
  });

  it("clicking Run now calls runNowCommand once with the enabled schedule id and shows the returned message", async () => {
    mockRunNowCommand.mockResolvedValue({
      success: false,
      error: "Schedule is disabled",
    });
    const user = userEvent.setup();
    renderView(overviewWith());

    await user.click(screen.getByRole("button", { name: "Run now" }));

    await waitFor(() =>
      expect(mockToast.error.mock.calls).toEqual([["Schedule is disabled"]]),
    );
    expect(mockRunNowCommand).toHaveBeenCalledTimes(1);
    expect(mockRunNowCommand.mock.calls[0]).toEqual([
      { scheduleId: "jobs.outbox-prune-daily" },
    ]);
    expect(mockRetryJobCommand).not.toHaveBeenCalled();
  });

  it("has no Run now button when every schedule is disabled", () => {
    renderView(
      overviewWith({
        schedules: [
          {
            id: "jobs.fixture-off",
            job: "jobs.outbox-prune",
            cron: "30 2 * * *",
            timezone: "UTC",
            enabled: false,
            nextRunLocal: null,
            nextRunUtc: null,
          },
        ],
      }),
    );

    expect(screen.queryByRole("button", { name: "Run now" })).toBeNull();
  });
});
