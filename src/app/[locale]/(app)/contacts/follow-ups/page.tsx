import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { FollowUpList } from "@/features/contacts/components/follow-up-list";
import { readFollowUpListFilters } from "@/features/contacts/contracts/follow-up-list.schemas";
import { countFollowUpsQuery } from "@/features/contacts/services/queries/count-follow-ups-query";
import { listFollowUpsQuery } from "@/features/contacts/services/queries/list-follow-ups-query";
import { listOwnersQuery } from "@/features/contacts/services/queries/list-owners-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface FollowUpsPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function FollowUpsPage({
  params,
  searchParams,
}: FollowUpsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("contacts.view");
  const input = await searchParams;
  const [t, result, counts, people] = await Promise.all([
    getTranslations("contacts"),
    listFollowUpsQuery(input),
    countFollowUpsQuery(input),
    listOwnersQuery(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("follow-ups-title")}
        actions={
          can(context, "contacts.manage") && (
            <Link
              href="/contacts/follow-up-reasons"
              className={buttonVariants({ variant: "outline" })}
            >
              {t("reasons-list")}
            </Link>
          )
        }
      />
      <FollowUpList
        result={result}
        counts={counts}
        filters={readFollowUpListFilters(input)}
        people={people}
        userId={context.userId}
        canEdit={can(context, "contacts.edit")}
      />
    </div>
  );
}
