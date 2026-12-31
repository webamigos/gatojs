"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DevtoolsTabProps } from "@/features/devtools/contracts/devtools-tabs";
import { Link } from "@/i18n/routing";
import { useServiceMode } from "@/shared/components/service-mode/service-mode-provider";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import type { ServiceModeConfirmation } from "@/shared/lib/auth/service-mode";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type { DevtoolsFlag } from "./contracts/flag-pages.types";
import type { ValueSource } from "./effective-value";

interface Question {
  key: string;
  organizationId: string | null;
  isOn: boolean;
  source: ValueSource | "not-read";
}

type Loaded = { organizationId: string; flags: DevtoolsFlag[] | null };

async function loadFlags(
  _input: undefined,
  confirmation?: ServiceModeConfirmation,
) {
  const { devtoolsFlags } = await import("./services/commands/devtools-flags");
  return devtoolsFlags(confirmation);
}

function useFlagsOfOrganization() {
  const { organizationId } = useServiceMode();
  const { run, dialog } = useServiceModeAction();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let isCurrent = true;
    const settle = (flags: DevtoolsFlag[] | null) => {
      if (isCurrent) {
        setLoaded({ organizationId, flags });
      }
    };
    run(loadFlags, undefined).then(
      (result) => settle(result?.data ?? null),
      () => settle(null),
    );
    return () => {
      isCurrent = false;
    };
  }, [run, organizationId]);

  return {
    loaded: loaded?.organizationId === organizationId ? loaded : null,
    dialog,
  };
}

function FlagsOfOrganization({ loaded }: { loaded: Loaded | null }) {
  const t = useTranslations("feature-flags");
  const locale = useLocale();
  if (loaded === null) {
    return null;
  }
  if (loaded.flags === null) {
    return (
      <p role="alert" className="text-xs text-destructive">
        {t("devtools-unavailable")}
      </p>
    );
  }
  if (loaded.flags.length === 0) {
    return <p className="text-xs text-muted-foreground">{t("empty")}</p>;
  }
  return (
    <Table aria-label={t("devtools-list")}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("column-flag")}</TableHead>
          <TableHead>{t("column-value")}</TableHead>
          <TableHead>{t("column-source")}</TableHead>
          <TableHead>{t("column-removal")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="text-xs">
        {loaded.flags.map(({ key, isOn, source, removeBy, isPastRemoval }) => {
          const day = removeBy && formatCalendarDay(removeBy, locale);
          return (
            <TableRow key={key}>
              <TableCell>{key}</TableCell>
              <TableCell>{t(isOn ? "value-on" : "value-off")}</TableCell>
              <TableCell>{t(`source-${source}`)}</TableCell>
              <TableCell>
                {day && isPastRemoval ? t("past-removal", { day }) : day}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function Questions({ entries }: Pick<DevtoolsTabProps, "entries">) {
  const t = useTranslations("feature-flags");
  if (entries.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("devtools-no-questions")}
      </p>
    );
  }
  return (
    <Table aria-label={t("devtools-questions")}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("column-flag")}</TableHead>
          <TableHead>{t("column-organization")}</TableHead>
          <TableHead>{t("column-value")}</TableHead>
          <TableHead>{t("column-source")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="text-xs">
        {entries.map(({ seq, data }) => {
          const { key, organizationId, isOn, source } = data as Question;
          return (
            <TableRow key={seq}>
              <TableCell>{key}</TableCell>
              <TableCell>{organizationId}</TableCell>
              <TableCell>{t(isOn ? "value-on" : "value-off")}</TableCell>
              <TableCell>{t(`source-${source}`)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export default function DevtoolsFlagsTab({ entries }: DevtoolsTabProps) {
  const t = useTranslations("feature-flags");
  const { loaded, dialog } = useFlagsOfOrganization();

  return (
    <div className="flex flex-col gap-3 p-2">
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("devtools-list")}
        </h3>
        <FlagsOfOrganization loaded={loaded} />
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">
          {t("devtools-questions")}
        </h3>
        <Questions entries={entries} />
      </section>
      <Link href="/admin/flags" className="text-xs underline">
        {t("devtools-open")}
      </Link>
      {dialog}
    </div>
  );
}
