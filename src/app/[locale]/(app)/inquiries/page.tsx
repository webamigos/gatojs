import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonVariants } from "@/components/ui/button-variants";
import { InquiriesTable } from "@/features/inquiries/components/inquiries-table";
import { readInquiryListFilters } from "@/features/inquiries/contracts/inquiry-list.schemas";
import { listFormOptionsQuery } from "@/features/inquiries/services/queries/list-form-options-query";
import { listInquiriesQuery } from "@/features/inquiries/services/queries/list-inquiries-query";
import { listMembersQuery } from "@/features/inquiries/services/queries/list-members-query";
import { Link } from "@/i18n/routing";
import { PageHeader } from "@/shared/components/page-header";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";

interface InquiriesPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function InquiriesPage({
  params,
  searchParams,
}: InquiriesPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  const context = await requirePermission("inquiries.view");
  const input = await searchParams;
  const [t, result, members, forms] = await Promise.all([
    getTranslations("inquiries"),
    listInquiriesQuery(input),
    listMembersQuery(),
    listFormOptionsQuery(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("inquiries-title")}
        actions={
          can(context, "inquiries.manage") && (
            <Link
              href="/inquiries/forms"
              className={buttonVariants({ variant: "outline" })}
            >
              {t("forms-title")}
            </Link>
          )
        }
      />
      <InquiriesTable
        result={result}
        filters={readInquiryListFilters(input)}
        members={members}
        forms={forms}
      />
    </div>
  );
}
