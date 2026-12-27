"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { defaultLocale } from "@/i18n/config";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DevtoolsTabProps } from "@/features/devtools/contracts/devtools-tabs";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { ServiceModeConfirmation } from "@/shared/lib/auth/service-mode";
import type { JobQueueCounts } from "./contracts/jobs-admin.types";

type EnqueueData = {
  job: string;
  organizationId: string | null;
  via: "outbox" | "direct";
  deduplicationId: string | null;
};

type CountsLoad =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; counts: Record<string, JobQueueCounts> };

async function loadOverview(
  _input: undefined,
  confirmation?: ServiceModeConfirmation,
) {
  const { devtoolsJobsOverview } =
    await import("./services/commands/devtools-overview");
  return devtoolsJobsOverview(confirmation);
}

function useQueueCounts(): {
  load: CountsLoad;
  dialog: ReturnType<typeof useServiceModeAction>["dialog"];
} {
  const { run, dialog } = useServiceModeAction();
  const [load, setLoad] = useState<CountsLoad>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    const settle = (next: CountsLoad) => {
      if (!cancelled) {
        setLoad(next);
      }
    };
    run(loadOverview, undefined)
      .then((result) => {
        if (result === null) {
          return;
        }
        const counts = result.success ? result.data?.counts : undefined;
        settle(
          counts !== undefined && Object.keys(counts).length > 0
            ? { status: "ready", counts }
            : { status: "unavailable" },
        );
      })
      .catch(() => settle({ status: "unavailable" }));
    return () => {
      cancelled = true;
    };
  }, [run]);

  return { load, dialog };
}

function EnqueueTable({ entries }: Pick<DevtoolsTabProps, "entries">) {
  const t = useTranslations("jobs");
  if (entries.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("devtools-no-enqueues")}
      </p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("col-job")}</TableHead>
          <TableHead>{t("col-organization")}</TableHead>
          <TableHead>{t("col-via")}</TableHead>
          <TableHead>{t("col-job-key")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => {
          const data = entry.data as EnqueueData;
          return (
            <TableRow key={entry.seq}>
              <TableCell className="text-xs">{data.job}</TableCell>
              <TableCell className="text-xs">
                {data.organizationId ?? t("none")}
              </TableCell>
              <TableCell className="text-xs">{t(`via-${data.via}`)}</TableCell>
              <TableCell className="text-xs">
                {data.deduplicationId ?? t("none")}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function CountsTable({ load }: { load: CountsLoad }) {
  const t = useTranslations("jobs");
  if (load.status === "unavailable") {
    return (
      <p role="alert" className="text-xs text-destructive">
        {t("devtools-unavailable")}
      </p>
    );
  }
  if (load.status === "loading") {
    return null;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("col-job")}</TableHead>
          <TableHead>{t("col-waiting")}</TableHead>
          <TableHead>{t("col-active")}</TableHead>
          <TableHead>{t("col-failed")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {Object.entries(load.counts).map(([queue, counts]) => (
          <TableRow key={queue}>
            <TableCell className="text-xs">{queue}</TableCell>
            <TableCell className="text-xs">{counts.waiting}</TableCell>
            <TableCell className="text-xs">{counts.active}</TableCell>
            <TableCell className="text-xs">{counts.failed}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function DevtoolsJobsTab({ entries }: DevtoolsTabProps) {
  const t = useTranslations("jobs");
  const locale = useLocale();
  const { load, dialog } = useQueueCounts();
  const adminHref =
    locale === defaultLocale ? "/admin/jobs" : `/${locale}/admin/jobs`;

  return (
    <div className="flex flex-col gap-3 p-2">
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("devtools-enqueues")}
        </h3>
        <EnqueueTable entries={entries} />
        <p className="text-xs text-muted-foreground">
          {t("devtools-worker-elsewhere")}
        </p>
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("section-queues")}
        </h3>
        <CountsTable load={load} />
      </section>
      <Link href={adminHref} className="text-xs underline">
        {t("devtools-open-admin")}
      </Link>
      {dialog}
    </div>
  );
}
