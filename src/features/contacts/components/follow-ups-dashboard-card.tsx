import { getLocale, getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/routing";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { can } from "@/shared/lib/auth/permissions";
import { countFollowUpsQuery } from "../services/queries/count-follow-ups-query";

const SHOWN_STATES = ["overdue", "today"] as const;

export default async function FollowUpsDashboardCard() {
  const context = await getOrgContext();
  if (!can(context, "contacts.view")) {
    return null;
  }
  const [t, locale, { states }] = await Promise.all([
    getTranslations("contacts"),
    getLocale(),
    countFollowUpsQuery({}),
  ]);

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>{t("follow-ups-mine-title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="grid grid-cols-2 gap-4">
          {SHOWN_STATES.map((state) => (
            <li key={state}>
              <Link
                href={`/contacts/follow-ups?state=${state}`}
                className="block rounded-lg border p-3 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="block text-sm text-muted-foreground">
                  {t(`follow-ups-${state}`)}
                </span>{" "}
                <span className="text-2xl font-semibold tabular-nums">
                  {states[state].toLocaleString(locale)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link
          href="/contacts/follow-ups"
          className="text-sm underline underline-offset-4"
        >
          {t("follow-ups-open-list")}
        </Link>
      </CardContent>
    </Card>
  );
}
