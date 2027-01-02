import { useLocale, type useTranslations } from "next-intl";
import type { ColumnDef, Row } from "@/components/ui/data-table";
import { Link } from "@/i18n/routing";
import { LG_COLUMN } from "@/shared/components/list/list-columns";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { formatDateTime } from "@/shared/lib/timezone";
import type { InquiryRow } from "../contracts/inquiry.types";
import { StatusBadge } from "./status-badge";

export function buildInquiryColumns(
  t: ReturnType<typeof useTranslations<"inquiries">>,
): ColumnDef<InquiryRow>[] {
  throw new Error("not implemented");
}
