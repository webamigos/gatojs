"use client";

import { useTranslations } from "next-intl";
import { DataTablePagination } from "@/components/ui/data-table";
import type { PaginatedResult } from "@/shared/types/common";
import { AUDIT_LOG_PAGE_SIZES } from "../contracts/audit-log.types";
import type { UpdateUrlParams } from "./use-audit-log-url-params";

interface AuditLogPaginationProps {
  result: PaginatedResult<unknown>;
  update: UpdateUrlParams;
}

export function AuditLogPagination({
  result,
  update,
}: AuditLogPaginationProps) {
  const t = useTranslations("audit-logs");
  return (
    <DataTablePagination
      page={result.currentPage}
      pageSize={result.pageSize}
      total={result.totalItems}
      pageSizeOptions={[...AUDIT_LOG_PAGE_SIZES]}
      onPageChange={(page) =>
        update((params) => params.set("page", String(page)))
      }
      onPageSizeChange={(size) =>
        update((params) => {
          params.set("pageSize", String(size));
          params.delete("page");
        })
      }
      resultsLabel={(from, to, total) => t("results", { from, to, total })}
      pageSizeLabel={t("page-size")}
      previousLabel={t("previous")}
      nextLabel={t("next")}
    />
  );
}
