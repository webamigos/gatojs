"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListSorting } from "@/shared/hooks/use-list-sorting";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { PaginatedResult } from "@/shared/types/common";
import {
  STATUS_FILTERS,
  type InquiryListFilters,
} from "../contracts/inquiry-list.schemas";
import type { InquiryRow } from "../contracts/inquiry.types";
import { buildInquiryColumns } from "./inquiry-columns";

interface InquiriesTableProps {
  result: PaginatedResult<InquiryRow>;
  filters: InquiryListFilters;
  members: readonly SelectOption[];
  forms: readonly SelectOption[];
}

export function InquiriesTable({
  result,
  filters,
  members,
  forms,
}: InquiriesTableProps): never {
  throw new Error("not implemented");
}
