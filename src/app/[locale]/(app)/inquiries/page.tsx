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
  throw new Error("not implemented");
}
