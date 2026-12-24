"use client";

import { useTranslations } from "next-intl";
import { ListPagination } from "@/shared/components/list/list-pagination";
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
    <ListPagination
      result={result}
      update={update}
      pageSizeOptions={AUDIT_LOG_PAGE_SIZES}
      resultsLabel={(from, to, total) => t("results", { from, to, total })}
      pageSizeLabel={t("page-size")}
      previousLabel={t("previous")}
      nextLabel={t("next")}
    />
  );
}
