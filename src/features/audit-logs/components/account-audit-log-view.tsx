"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { ListRegion } from "@/shared/components/list/list-region";
import type { PaginatedResult } from "@/shared/types/common";
import {
  changedFieldsDataSchema,
  passwordMethodDataSchema,
  removedUserDataSchema,
} from "../contracts/account-audit-log-data.schemas";
import {
  ACCOUNT_AUDIT_ACTIONS,
  type AccountAuditLogFilters,
  type AccountAuditLogRow,
} from "../contracts/account-audit-log.types";
import {
  ActorCell,
  ChannelBadge,
  CreatedAtCell,
  renderChangeDetails,
} from "./audit-log-cells";
import {
  ActionFilterField,
  DateRangeFilterFields,
} from "./audit-log-filter-fields";
import { AuditLogPagination } from "./audit-log-pagination";
import { useAuditActionLabel } from "./use-audit-action-label";
import { useAuditLogUrlParams } from "./use-audit-log-url-params";

interface AccountAuditLogViewProps {
  result: PaginatedResult<AccountAuditLogRow>;
  filters: AccountAuditLogFilters;
}

function SubjectCell({ row }: { row: AccountAuditLogRow }) {
  if (row.subject) {
    return (
      <div>
        <div className="text-sm">{row.subject.name}</div>
        <div className="font-mono text-[11px] text-muted-foreground">
          {row.subject.id}
        </div>
      </div>
    );
  }
  const removed = removedUserDataSchema.safeParse(row.newData);
  return removed.success ? (
    <span className="font-mono text-[11px]">{removed.data.userId}</span>
  ) : (
    <span className="text-muted-foreground">-</span>
  );
}

function useChangeSummary(): (row: AccountAuditLogRow) => string | null {
  const t = useTranslations("audit-logs");
  return ({ action, newData }) => {
    if (action === "account.profile_updated") {
      const changed = changedFieldsDataSchema.safeParse(newData);
      return changed.success
        ? `${t("detail-fields")}: ${changed.data.fields.join(", ")}`
        : null;
    }
    if (action === "account.password_changed") {
      const password = passwordMethodDataSchema.safeParse(newData);
      return password.success
        ? t(`password-method-${password.data.method}`)
        : null;
    }
    return null;
  };
}

function ActionCell({ row }: { row: AccountAuditLogRow }) {
  const actionLabel = useAuditActionLabel();
  const summary = useChangeSummary()(row);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-sm">{actionLabel(row.action)}</span>
        <ChannelBadge channel={row.channel} />
      </div>
      {summary && (
        <div className="text-xs text-muted-foreground">{summary}</div>
      )}
    </div>
  );
}

export function AccountAuditLogView({
  result,
  filters,
}: AccountAuditLogViewProps) {
  const t = useTranslations("audit-logs");
  const tc = useTranslations("common");
  const actionLabel = useAuditActionLabel();
  const { update, setFilter, setDayRange, clear, clearCount, isPending } =
    useAuditLogUrlParams("/audit-log?tab=accounts");

  const [columnVisibility, setColumnVisibility] =
    useColumnVisibility("audit-log-accounts");

  const columns = useMemo(
    (): ColumnDef<AccountAuditLogRow>[] => [
      {
        id: "createdAt",
        header: t("col-date"),
        meta: { label: t("col-date") },
        cell: ({ row }) => <CreatedAtCell createdAt={row.original.createdAt} />,
      },
      {
        id: "action",
        header: t("col-action"),
        meta: { label: t("col-action") },
        cell: ({ row }) => <ActionCell row={row.original} />,
      },
      {
        id: "subject",
        header: t("col-subject"),
        meta: { label: t("col-subject") },
        cell: ({ row }) => <SubjectCell row={row.original} />,
      },
      {
        id: "actor",
        header: t("col-user"),
        meta: { label: t("col-user") },
        cell: ({ row }) => (
          <ActorCell
            actor={row.original.actor}
            impersonator={row.original.impersonator}
          />
        ),
      },
    ],
    [t],
  );

  const isFiltered = Boolean(
    filters.action || filters.subjectUserId || filters.from || filters.to,
  );
  const hasNoRowsAtAll = !isFiltered && result.totalItems === 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardContent>
          <div className="flex flex-wrap items-end gap-x-3 gap-y-5 pb-2">
            <ActionFilterField
              value={filters.action}
              actions={ACCOUNT_AUDIT_ACTIONS}
              actionLabel={actionLabel}
              onChange={(value) => setFilter("action", value)}
            />
            <DateRangeFilterFields
              key={clearCount}
              from={filters.from}
              to={filters.to}
              onChange={setDayRange}
            />
            {isFiltered && (
              <Button variant="ghost" size="sm" className="h-8" onClick={clear}>
                {tc("clear-filters")}
              </Button>
            )}
            {result.items.length > 0 && (
              <div className="ml-auto">
                <DataTableColumnVisibility
                  columns={columns}
                  visibility={columnVisibility}
                  onVisibilityChange={setColumnVisibility}
                  size="default"
                />
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <ListRegion isPending={isPending}>
        {result.items.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground">
            {hasNoRowsAtAll ? t("accounts-empty") : t("no-results")}
          </div>
        ) : (
          <>
            <Card className="py-0">
              <CardContent className="p-0">
                <DataTable
                  columns={columns}
                  data={result.items}
                  enableSorting={false}
                  columnVisibility={columnVisibility}
                  onColumnVisibilityChange={setColumnVisibility}
                  renderSubRow={renderChangeDetails}
                />
              </CardContent>
            </Card>
            <AuditLogPagination result={result} update={update} />
          </>
        )}
      </ListRegion>
    </div>
  );
}
