import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEnMessages from "@/app/messages/en.json";
import corePlMessages from "@/app/messages/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TestIntlProvider } from "@/test/intl";
import enMessages from "../../i18n/en.json";
import plMessages from "../../i18n/pl.json";
import type { JobsOverview } from "../../contracts/jobs-admin.types";

const { mockRunNowCommand, mockRefresh, mockToast } = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn() },
  mockRunNowCommand: vi.fn(),
  mockRefresh: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: mockToast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
vi.mock("../../services/commands/retry-job-command", () => ({
  retryJobCommand: vi.fn(),
}));
vi.mock("../../services/commands/run-now-command", () => ({
  runNowCommand: (...args: unknown[]) => mockRunNowCommand(...args),
}));

import { JobsAdminView } from "../jobs-admin-view";

const OVERVIEW: JobsOverview = {
  redis: "ok",
  counts: {},
  schedules: [
    {
      id: "jobs.outbox-prune-daily",
      job: "jobs.outbox-prune",
      cron: "15 4 * * *",
      timezone: "UTC",
      enabled: true,
      nextRunLocal: "2026-12-05 04:15",
      nextRunUtc: "2026-12-05 04:15",
    },
  ],
  organizationSchedules: [
    {
      id: "jobs.org-daily",
      job: "jobs.org-report",
      cron: "0 9 * * *",
      dueNextHourCount: 2,
    },
    {
      id: "jobs.org-weekly",
      job: "jobs.org-report",
      cron: "0 9 * * 1",
      dueNextHourCount: 0,
    },
  ],
  outbox: {
    pendingCount: 0,
    oldestPendingSeconds: null,
    failingDispatchCount: 0,
    unknownJobCount: 0,
  },
  failedJobs: [],
  workers: {
    live: [{ id: "worker-host-1", lastBeatAt: 1_796_373_000_000 }],
    noWorkerRunning: false,
  },
};

const MESSAGES = {
  en: { serviceMode: coreEnMessages.serviceMode, jobs: enMessages },
  pl: { serviceMode: corePlMessages.serviceMode, jobs: plMessages },
};

function renderView({
  locale = "en",
  serviceMode = false,
}: { locale?: "en" | "pl"; serviceMode?: boolean } = {}) {
  render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-1"
        organizationName="Acme"
      >
        <JobsAdminView overview={OVERVIEW} />
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
}

function runButton(scheduleId: string, name = "Run now for Acme") {
  const row = screen.getByRole("row", { name: new RegExp(scheduleId) });
  return within(row).getByRole("button", { name });
}

beforeEach(() => {
  mockRefresh.mockReset();
  mockToast.success.mockReset();
  mockToast.error.mockReset();
  mockRunNowCommand.mockReset();
  mockRunNowCommand.mockResolvedValue({
    success: true,
    data: { job: "jobs.org-report", outboxId: "outbox-9" },
  });
});

describe("JobsAdminView running a schedule for the active organization", () => {
  it.each([
    ["en", "Run now for Acme"],
    ["pl", "Uruchom teraz dla: Acme"],
  ] as const)(
    "names the organization on the button in %s",
    (locale, buttonName) => {
      renderView({ locale });

      expect(runButton("jobs.org-daily", buttonName)).toBeEnabled();
      expect(runButton("jobs.org-weekly", buttonName)).toBeEnabled();
    },
  );

  it("names no organization on the button of an app-wide schedule", () => {
    renderView();

    expect(runButton("jobs.outbox-prune-daily", "Run now")).toBeEnabled();
  });

  it("runs the clicked schedule and says that it was enqueued", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(runButton("jobs.org-daily"));

    await waitFor(() =>
      expect(mockToast.success.mock.calls).toEqual([["Schedule enqueued"]]),
    );
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockRunNowCommand).toHaveBeenCalledTimes(1);
    expect(mockRunNowCommand.mock.calls[0]?.[0]).toEqual({
      scheduleId: "jobs.org-daily",
      shownOrganizationId: "org-1",
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("sends no organization for an app-wide schedule", async () => {
    const user = userEvent.setup();
    renderView();

    await user.click(runButton("jobs.outbox-prune-daily", "Run now"));

    await waitFor(() =>
      expect(mockToast.success.mock.calls).toEqual([["Schedule enqueued"]]),
    );
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockRunNowCommand.mock.calls).toEqual([
      [{ scheduleId: "jobs.outbox-prune-daily" }],
    ]);
  });

  it("shows the refusal and not the success message", async () => {
    mockRunNowCommand.mockResolvedValue({
      success: false,
      code: "jobs.schedule-disabled",
      error: "The schedule is disabled",
    });
    const user = userEvent.setup();
    renderView();

    await user.click(runButton("jobs.org-weekly"));

    await waitFor(() =>
      expect(mockToast.error.mock.calls).toEqual([
        ["The schedule is disabled"],
      ]),
    );
    expect(mockRunNowCommand.mock.calls[0]?.[0]).toEqual({
      scheduleId: "jobs.org-weekly",
      shownOrganizationId: "org-1",
    });
    expect(mockToast.success).not.toHaveBeenCalled();
  });

  it("calls the command once for a double click and disables every run button until it ends", async () => {
    let finish: (result: unknown) => void = () => undefined;
    mockRunNowCommand.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    renderView();

    await user.dblClick(runButton("jobs.org-daily"));

    expect(mockRunNowCommand).toHaveBeenCalledTimes(1);
    expect(runButton("jobs.org-daily")).toBeDisabled();
    expect(runButton("jobs.org-weekly")).toBeDisabled();
    expect(runButton("jobs.outbox-prune-daily", "Run now")).toBeDisabled();

    finish({ success: true, data: {} });
    await waitFor(() => expect(runButton("jobs.org-daily")).toBeEnabled());
  });
});

describe("JobsAdminView running a schedule for an organization in service mode", () => {
  it("asks first and passes the confirmation of the active organization", async () => {
    const user = userEvent.setup();
    renderView({ serviceMode: true });

    await user.click(runButton("jobs.org-daily"));
    const dialog = await screen.findByRole("alertdialog");
    expect(mockRunNowCommand).not.toHaveBeenCalled();

    await user.click(
      within(dialog).getByRole("button", {
        name: coreEnMessages.serviceMode["dialog-confirm"],
      }),
    );

    await waitFor(() =>
      expect(mockToast.success.mock.calls).toEqual([["Schedule enqueued"]]),
    );
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockRunNowCommand.mock.calls).toEqual([
      [
        { scheduleId: "jobs.org-daily", shownOrganizationId: "org-1" },
        { serviceModeConfirmed: true, organizationId: "org-1" },
      ],
    ]);
  });

  it("runs nothing after Cancel", async () => {
    const user = userEvent.setup();
    renderView({ serviceMode: true });

    await user.click(runButton("jobs.org-daily"));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", {
        name: coreEnMessages.serviceMode["dialog-cancel"],
      }),
    );

    await waitFor(() => expect(runButton("jobs.org-daily")).toBeEnabled());
    expect(mockRunNowCommand).not.toHaveBeenCalled();
    expect(mockToast.error).not.toHaveBeenCalled();
    expect(mockToast.success).not.toHaveBeenCalled();
  });
});
