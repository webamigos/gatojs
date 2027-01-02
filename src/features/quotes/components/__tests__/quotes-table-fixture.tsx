import { vi } from "vitest";
import type { QuoteListFilters } from "../../contracts/quote-list.schemas";
import type { QuoteRow } from "../../contracts/quote.types";
import { QuotesTable } from "../quotes-table";
import {
  address,
  CONTOSO_ID,
  NORTHWIND_ID,
  open,
  OTHER_QUOTE_ID,
  OWNERS,
  QUOTE_ID,
  resetQuotesUi,
  type Locale,
  type User,
} from "./quotes-ui-fixture";

export const FIRST: QuoteRow = {
  id: QUOTE_ID,
  number: "Q/1/2027",
  customer: { kind: "company", name: "Northwind Traders" },
  ownerName: "Olga Owner",
  currency: "EUR",
  status: "draft",
  validUntil: "2027-04-15",
  net: "1000",
  tax: "230",
  gross: "1230.5",
};

export const SECOND: QuoteRow = {
  ...FIRST,
  id: OTHER_QUOTE_ID,
  number: "Q/2/2027",
  customer: { kind: "company", name: "Contoso" },
  ownerName: null,
  currency: "JPY",
  status: "rejected",
  gross: "1044",
};

export const NORTHWIND = { value: NORTHWIND_ID, label: "Northwind Traders" };

export function resetTable(): void {
  resetQuotesUi();
  vi.stubGlobal("fetch", async () =>
    Response.json({
      options: [NORTHWIND, { value: CONTOSO_ID, label: "Contoso" }],
      hasMore: false,
    }),
  );
}

interface TableOptions {
  filters?: Partial<QuoteListFilters>;
  company?: typeof NORTHWIND | null;
  canEdit?: boolean;
  query?: string;
  totalItems?: number;
  locale?: Locale;
}

export function openTable(
  rows: QuoteRow[],
  {
    filters,
    company = null,
    canEdit = true,
    query = "",
    totalItems = rows.length,
    locale,
  }: TableOptions = {},
): User {
  address.params = new URLSearchParams(query);
  return open(
    <QuotesTable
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
        sortDir: "desc",
        archived: false,
        status: undefined,
        ownerId: undefined,
        companyId: undefined,
        buyer: undefined,
        endsSoon: false,
        ...filters,
      }}
      owners={OWNERS}
      company={company}
      canEdit={canEdit}
    />,
    { locale },
  );
}
