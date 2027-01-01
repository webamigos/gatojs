import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { FlagOrganizations } from "@/features/feature-flags/components/flag-organizations";
import { FlagStateForm } from "@/features/feature-flags/components/flag-state-form";
import { getFlagDetailsQuery } from "@/features/feature-flags/services/queries/flag-details-query";
import type { Locale } from "@/i18n/config";
import { PageHeader } from "@/shared/components/page-header";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { textSchema, valueOrUndefined } from "@/shared/lib/list/list-params";
import { formatCalendarDay, formatDateTime } from "@/shared/lib/timezone";

interface FlagPageProps {
  params: Promise<{ locale: string; key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function FlagPage({
  params,
  searchParams,
}: FlagPageProps) {
  const { locale, key } = await params;
  setRequestLocale(locale);
  const { timezone } = await requireModuleAccess("feature-flags");

  const input = await searchParams;
  const [t, flag] = await Promise.all([
    getTranslations("feature-flags"),
    getFlagDetailsQuery(key, input, locale as Locale),
  ]);
  if (flag === null) {
    notFound();
  }

  const lastChange = [
    flag.updatedAt &&
      formatDateTime(flag.updatedAt, { timeZone: timezone, locale }),
    flag.updatedBy,
  ].filter(Boolean);

  return (
    <div className="space-y-8">
      <PageHeader
        title={flag.label}
        description={<span className="font-mono">{flag.key}</span>}
      />
      <div className="space-y-1 text-sm text-muted-foreground empty:hidden">
        {flag.permanent && <p>{t("permanent", { reason: flag.permanent })}</p>}
        {flag.removeBy && flag.isPastRemoval && (
          <p>
            {t("past-removal", {
              day: formatCalendarDay(flag.removeBy, locale),
            })}
          </p>
        )}
        {lastChange.length > 0 && (
          <p>{t("last-change", { details: lastChange.join(", ") })}</p>
        )}
      </div>
      <FlagStateForm flag={flag} />
      <FlagOrganizations
        flagKey={flag.key}
        isOffForEverybody={flag.state === "off-for-everybody"}
        list={flag.list}
        search={valueOrUndefined(textSchema, input.search)}
      />
    </div>
  );
}
