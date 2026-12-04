export interface JobQueueCounts {
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
}

export interface JobsOverviewSchedule {
  id: string;
  job: string;
  cron: string;
  timezone: string;
  enabled: boolean;
  nextRunLocal: string | null;
  nextRunUtc: string | null;
}

export interface JobsOverviewOrganizationSchedule {
  id: string;
  job: string;
  cron: string;
  dueNextHourCount: number;
}

export interface JobsOverviewOutbox {
  pendingCount: number;
  oldestPendingSeconds: number | null;
  failingDispatchCount: number;
  unknownJobCount: number;
}

export interface JobsOverviewFailedJob {
  job: string;
  jobId: string;
  organizationName: string | null;
  attempts: number;
  failedAt: string | null;
  failedReason: string;
}

export interface JobsOverviewWorker {
  id: string;
  lastBeatAt: number;
}

export interface JobsOverview {
  redis: "ok" | "unreachable";
  counts: Record<string, JobQueueCounts>;
  schedules: JobsOverviewSchedule[];
  organizationSchedules: JobsOverviewOrganizationSchedule[];
  outbox: JobsOverviewOutbox;
  failedJobs: JobsOverviewFailedJob[];
  workers: { live: JobsOverviewWorker[]; noWorkerRunning: boolean };
}
