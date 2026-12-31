"use client";

import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Link } from "@/i18n/routing";
import { STICKY_ACTIONS_COLUMN } from "@/shared/components/list/list-columns";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type {
  AppStateChoice,
  FlagLeftover,
  FlagOverview,
  FlagsOverview,
} from "../contracts/flag-pages.types";
import { flagStateKey } from "./flag-state-key";
import { RemoveValuesButton } from "./remove-values-button";

const STATE_BADGES = {
  default: "outline",
  on: "success",
  "off-for-everybody": "destructive",
} as const satisfies Record<AppStateChoice, string>;

function RemovalDay({ removeBy, isPastRemoval }: FlagOverview) {
  const t = useTranslations("feature-flags");
  const locale = useLocale();
  if (removeBy === null) {
    return null;
  }
  const day = formatCalendarDay(removeBy, locale);
  return isPastRemoval ? (
    <Badge variant="warning">{t("past-removal", { day })}</Badge>
  ) : (
    day
  );
}

function Flags({ flags }: { flags: FlagOverview[] }) {
  const t = useTranslations("feature-flags");
  return (
    <Card className="py-0">
      <Table aria-label={t("title")}>
        <TableHeader>
          <TableRow>
            <TableHead>{t("column-flag")}</TableHead>
            <TableHead>{t("column-state")}</TableHead>
            <TableHead>{t("column-organizations")}</TableHead>
            <TableHead>{t("column-removal")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {flags.map((flag) => (
            <TableRow key={flag.key}>
              <TableCell>
                <Link
                  href={`/admin/flags/${flag.key}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {flag.label}
                </Link>
                <span className="block font-mono text-xs text-muted-foreground">
                  {flag.key}
                </span>
              </TableCell>
              <TableCell>
                <Badge variant={STATE_BADGES[flag.state]}>
                  {t(flagStateKey(flag))}
                </Badge>
              </TableCell>
              <TableCell>{flag.organizations}</TableCell>
              <TableCell>
                <RemovalDay {...flag} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function NoFlags() {
  const t = useTranslations("feature-flags");
  return (
    <Card>
      <CardContent className="space-y-1 text-center">
        <p className="font-medium">{t("empty")}</p>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {t("empty-hint")}
        </p>
      </CardContent>
    </Card>
  );
}

function Leftovers({ leftovers }: { leftovers: FlagLeftover[] }) {
  const t = useTranslations("feature-flags");
  return (
    <section className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t("leftovers")}</h2>
        <p className="text-sm text-muted-foreground">{t("leftovers-hint")}</p>
      </div>
      <Card className="py-0">
        <Table aria-label={t("leftovers")}>
          <TableHeader>
            <TableRow>
              <TableHead>{t("column-flag")}</TableHead>
              <TableHead>{t("column-organizations")}</TableHead>
              <TableHead className={STICKY_ACTIONS_COLUMN.className}>
                <span className="sr-only">{t("remove-values")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {leftovers.map(({ key, organizations }) => (
              <TableRow key={key}>
                <TableCell className="font-mono text-xs">{key}</TableCell>
                <TableCell>{organizations}</TableCell>
                <TableCell className={STICKY_ACTIONS_COLUMN.cellClassName}>
                  <RemoveValuesButton flagKey={key} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </section>
  );
}

export function FlagsTable({
  overview: { flags, leftovers },
}: {
  overview: FlagsOverview;
}) {
  return (
    <div className="space-y-8">
      {flags.length > 0 ? <Flags flags={flags} /> : <NoFlags />}
      {leftovers.length > 0 && <Leftovers leftovers={leftovers} />}
    </div>
  );
}
