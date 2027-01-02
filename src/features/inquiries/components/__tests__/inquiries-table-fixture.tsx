import type { SelectOption } from "@/shared/lib/options/select-option";
import type { InquiryListFilters } from "../../contracts/inquiry-list.schemas";
import type { InquiryRow } from "../../contracts/inquiry.types";
import { InquiriesTable } from "../inquiries-table";
import {
  address,
  FORM_ID,
  MEMBERS,
  open,
  OTHER_FORM_ID,
  type Locale,
  type User,
} from "./inquiries-ui-fixture";

export const FORMS: SelectOption[] = [
  { value: FORM_ID, label: "Website" },
  { value: OTHER_FORM_ID, label: "Old fair" },
];

interface TableOptions {
  filters?: Partial<InquiryListFilters>;
  forms?: SelectOption[];
  query?: string;
  totalItems?: number;
  locale?: Locale;
}

export function openTable(
  rows: InquiryRow[],
  {
    filters,
    forms = FORMS,
    query = "",
    totalItems = rows.length,
    locale,
  }: TableOptions = {},
): User {
  address.params = new URLSearchParams(query);
  return open(
    <InquiriesTable
      result={{
        items: rows,
        totalItems,
        totalPages: Math.ceil(totalItems / 50),
        currentPage: 1,
        pageSize: 50,
      }}
      filters={{
        page: 1,
        pageSize: 50,
        search: undefined,
        sortBy: "createdAt",
        sortDir: "asc",
        status: undefined,
        ownerId: undefined,
        formId: undefined,
        ...filters,
      }}
      members={MEMBERS}
      forms={forms}
    />,
    { locale },
  );
}
