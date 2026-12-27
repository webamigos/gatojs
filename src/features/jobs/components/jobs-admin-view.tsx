"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { InlineAlert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { STICKY_ACTIONS_COLUMN } from "@/shared/components/list/list-columns";
import { useServiceMode } from "@/shared/components/service-mode/service-mode-provider";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { OperationResult } from "@/shared/types/common";
import type { JobsOverview } from "../contracts/jobs-admin.types";
import { retryJobCommand } from "../services/commands/retry-job-command";
import { runNowCommand } from "../services/commands/run-now-command";
import { useOverviewPolling } from "./use-overview-polling";

interface JobsAdminViewProps {
  overview: JobsOverview;
}

type Translate = ReturnType<typeof useTranslations>;

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Alerts({ overview, t }: { overview: JobsOverview; t: Translate }) {
  if (overview.redis === "unreachable") {
    return <InlineAlert variant="destructive" title={t("alert-redis")} />;
  }
  if (overview.workers.noWorkerRunning) {
    return <InlineAlert variant="warning" title={t("alert-no-worker")} />;
  }
  return null;
}

function QueuesSection({
  overview,
  t,
}: {
  overview: JobsOverview;
  t: Translate;
}) {
  return (
    <Section title={t("section-queues")}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("col-job")}</TableHead>
            <TableHead>{t("col-waiting")}</TableHead>
            <TableHead>{t("col-active")}</TableHead>
            <TableHead>{t("col-delayed")}</TableHead>
            <TableHead>{t("col-failed")}</TableHead>
            <TableHead>{t("col-completed")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {Object.entries(overview.counts).map(([job, counts]) => (
            <TableRow key={job}>
              <TableCell>{job}</TableCell>
              <TableCell>{counts.waiting}</TableCell>
              <TableCell>{counts.active}</TableCell>
              <TableCell>{counts.delayed}</TableCell>
              <TableCell>{counts.failed}</TableCell>
              <TableCell>{counts.completed}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function SchedulesSection({
  overview,
  t,
  onRunNow,
  busy,
}: {
  overview: JobsOverview;
  t: Translate;
  onRunNow: (scheduleId: string) => void;
  busy: boolean;
}) {
  return (
    <Section title={t("section-schedules")}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("col-schedule")}</TableHead>
            <TableHead>{t("col-job")}</TableHead>
            <TableHead>{t("col-cron")}</TableHead>
            <TableHead>{t("col-zone")}</TableHead>
            <TableHead>{t("col-next-run-local")}</TableHead>
            <TableHead>{t("col-next-run-utc")}</TableHead>
            <TableHead>{t("col-status")}</TableHead>
            <TableHead className={STICKY_ACTIONS_COLUMN.className} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {overview.schedules.map((schedule) => (
            <TableRow key={schedule.id}>
              <TableCell>{schedule.id}</TableCell>
              <TableCell>{schedule.job}</TableCell>
              <TableCell>{schedule.cron}</TableCell>
              <TableCell>{schedule.timezone}</TableCell>
              <TableCell>{schedule.nextRunLocal ?? t("none")}</TableCell>
              <TableCell>{schedule.nextRunUtc ?? t("none")}</TableCell>
              <TableCell>
                <Badge variant={schedule.enabled ? "default" : "outline"}>
                  {schedule.enabled
                    ? t("status-enabled")
                    : t("status-disabled")}
                </Badge>
              </TableCell>
              <TableCell className={STICKY_ACTIONS_COLUMN.cellClassName}>
                {schedule.enabled && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onRunNow(schedule.id)}
                  >
                    {t("run-now")}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function OrganizationSchedulesSection({
  overview,
  t,
  organizationName,
  onRunNow,
  busy,
}: {
  overview: JobsOverview;
  t: Translate;
  organizationName: string;
  onRunNow: (scheduleId: string) => void;
  busy: boolean;
}) {
  if (overview.organizationSchedules.length === 0) {
    return null;
  }
  const runNowLabel = t("run-now-organization", {
    organization: organizationName,
  });
  return (
    <Section title={t("section-organization-schedules")}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("col-schedule")}</TableHead>
            <TableHead>{t("col-job")}</TableHead>
            <TableHead>{t("col-cron")}</TableHead>
            <TableHead>{t("col-due-next-hour")}</TableHead>
            <TableHead className={STICKY_ACTIONS_COLUMN.className} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {overview.organizationSchedules.map((schedule) => (
            <TableRow key={schedule.id}>
              <TableCell>{schedule.id}</TableCell>
              <TableCell>{schedule.job}</TableCell>
              <TableCell>{schedule.cron}</TableCell>
              <TableCell>{schedule.dueNextHourCount}</TableCell>
              <TableCell className={STICKY_ACTIONS_COLUMN.cellClassName}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  className="max-w-40 sm:max-w-64"
                  title={runNowLabel}
                  onClick={() => onRunNow(schedule.id)}
                >
                  <span className="truncate">{runNowLabel}</span>
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function OutboxSection({
  overview,
  t,
}: {
  overview: JobsOverview;
  t: Translate;
}) {
  const { outbox } = overview;
  const stats: [string, string][] = [
    [t("outbox-pending"), String(outbox.pendingCount)],
    [t("outbox-oldest"), String(outbox.oldestPendingSeconds ?? t("none"))],
    [t("outbox-failing"), String(outbox.failingDispatchCount)],
    [t("outbox-unknown"), String(outbox.unknownJobCount)],
  ];
  return (
    <Section title={t("section-outbox")}>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function FailedJobsSection({
  overview,
  t,
  onRetry,
  busy,
}: {
  overview: JobsOverview;
  t: Translate;
  onRetry: (job: string, jobId: string) => void;
  busy: boolean;
}) {
  return (
    <Section title={t("section-failed")}>
      {overview.failedJobs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("no-failed")}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("col-job")}</TableHead>
              <TableHead>{t("col-organization")}</TableHead>
              <TableHead>{t("col-attempts")}</TableHead>
              <TableHead>{t("col-failed-at")}</TableHead>
              <TableHead>{t("col-reason")}</TableHead>
              <TableHead className={STICKY_ACTIONS_COLUMN.className} />
            </TableRow>
          </TableHeader>
          <TableBody>
            {overview.failedJobs.map((failed) => (
              <TableRow key={`${failed.job}:${failed.jobId}`}>
                <TableCell>{failed.job}</TableCell>
                <TableCell>{failed.organizationName ?? t("none")}</TableCell>
                <TableCell>{failed.attempts}</TableCell>
                <TableCell>{failed.failedAt ?? t("none")}</TableCell>
                <TableCell className="whitespace-normal break-words">
                  {failed.failedReason}
                </TableCell>
                <TableCell className={STICKY_ACTIONS_COLUMN.cellClassName}>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => onRetry(failed.job, failed.jobId)}
                  >
                    {t("retry")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}

function WorkersSection({
  overview,
  t,
}: {
  overview: JobsOverview;
  t: Translate;
}) {
  return (
    <Section title={t("section-workers")}>
      {overview.workers.live.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("no-workers")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {overview.workers.live.map((worker) => (
            <li key={worker.id}>
              {worker.id} (
              {t("worker-last-beat", {
                time: new Date(worker.lastBeatAt).toISOString(),
              })}
              )
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function JobsAdminView({ overview }: JobsAdminViewProps) {
  const t = useTranslations("jobs");
  const router = useRouter();
  const { run, dialog } = useServiceModeAction();
  const { organizationId, organizationName } = useServiceMode();
  const [busy, setBusy] = useState(false);
  useOverviewPolling();

  async function perform(
    attempt: () => Promise<OperationResult<unknown> | null>,
    successMessage: string,
  ) {
    setBusy(true);
    try {
      const result = await attempt();
      if (result === null) {
        return;
      }
      if (result.success) {
        toast.success(successMessage);
      } else {
        toast.error(result.error || t("message-failed"));
      }
      router.refresh();
    } catch {
      toast.error(t("message-failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Alerts overview={overview} t={t} />
      <QueuesSection overview={overview} t={t} />
      <SchedulesSection
        overview={overview}
        t={t}
        busy={busy}
        onRunNow={(scheduleId) =>
          perform(
            () => run(runNowCommand, { scheduleId }),
            t("message-triggered"),
          )
        }
      />
      <OrganizationSchedulesSection
        overview={overview}
        t={t}
        organizationName={organizationName}
        busy={busy}
        onRunNow={(scheduleId) =>
          perform(
            () =>
              run(runNowCommand, {
                scheduleId,
                shownOrganizationId: organizationId,
              }),
            t("message-triggered"),
          )
        }
      />
      <OutboxSection overview={overview} t={t} />
      <FailedJobsSection
        overview={overview}
        t={t}
        busy={busy}
        onRetry={(job, jobId) =>
          perform(
            () => run(retryJobCommand, { job, jobId }),
            t("message-retried"),
          )
        }
      />
      <WorkersSection overview={overview} t={t} />
      {dialog}
    </div>
  );
}
