"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { SortingState } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { clientModules } from "@/modules.client.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { PaginatedResult } from "@/shared/types/common";
import {
  AUDIT_LOG_SORT_COLUMNS,
  type AuditLogActorOption,
  type AuditLogFilters,
  type AuditLogRow,
  type AuditLogSortColumn,
} from "../contracts/audit-log.types";
import { ACCOUNT_ONLY_AUDIT_ACTIONS } from "../contracts/account-audit-log.types";
import {
  ActionFilterField,
  DateRangeFilterFields,
  FILTER_ALL,
  FilterField,
} from "./audit-log-filter-fields";
import { AuditLogPagination } from "./audit-log-pagination";
import {
  ActorCell,
  ChannelBadge,
  CreatedAtCell,
  renderChangeDetails,
} from "./audit-log-cells";
import { useAuditActionLabel } from "./use-audit-action-label";
import { useAuditLogUrlParams } from "./use-audit-log-url-params";

interface AuditLogViewProps {
  result: PaginatedResult<AuditLogRow>;
  filters: AuditLogFilters;
  actors: AuditLogActorOption[];
}

const accountOnlyActions: readonly string[] = ACCOUNT_ONLY_AUDIT_ACTIONS;
const registry: readonly ModuleDef[] = clientModules;
const organizationActions = registry
  .flatMap((moduleDef) => moduleDef.auditActions ?? [])
  .map(({ action }) => action)
  .filter((action) => !accountOnlyActions.includes(action));

function isSortColumn(id: string): id is AuditLogSortColumn {
  return (AUDIT_LOG_SORT_COLUMNS as readonly string[]).includes(id);
}

interface TextFilterFieldProps {
  id: string;
  label: string;
  className: string;
  value: string | undefined;
  onCommit: (value: string) => void;
}

function TextFilterField({
  id,
  label,
  className,
  value,
  onCommit,
}: TextFilterFieldProps) {
  const current = value ?? "";
  const [draft, setDraft] = useState(current);
  const [syncedValue, setSyncedValue] = useState(current);
  const [isFocused, setIsFocused] = useState(false);

  if (current !== syncedValue) {
    setSyncedValue(current);
    if (!isFocused) {
      setDraft(current);
    }
  }

  function handleBlur(text: string) {
    setIsFocused(false);
    if (text.trim() !== current) {
      onCommit(text);
    }
  }

  return (
    <FilterField label={label} htmlFor={id} className={className}>
      <Input
        id={id}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => setIsFocused(true)}
        onBlur={(event) => handleBlur(event.target.value)}
      />
    </FilterField>
  );
}

export function AuditLogView({ result, filters, actors }: AuditLogViewProps) {
  const t = useTranslations("audit-logs");
  const tc = useTranslations("common");
  const { update, setFilter, clear } = useAuditLogUrlParams("/audit-log");

  const actionLabel = useAuditActionLabel();

  const sorting: SortingState = [
    { id: filters.sortBy, desc: filters.sortDir === "desc" },
  ];

  function handleSortingChange(next: SortingState) {
    const [first] = next;
    update((params) => {
      if (first && isSortColumn(first.id)) {
        params.set("sortBy", first.id);
        params.set("sortDir", first.desc ? "desc" : "asc");
      } else {
        params.delete("sortBy");
        params.delete("sortDir");
      }
      params.delete("page");
    });
  }

  const [columnVisibility, setColumnVisibility] =
    useColumnVisibility("audit-log");

  const columns = useMemo(
    (): ColumnDef<AuditLogRow>[] => [
      {
        id: "createdAt",
        accessorFn: (row) => row.createdAt,
        header: t("col-date"),
        meta: { label: t("col-date") },
        cell: ({ row }) => <CreatedAtCell createdAt={row.original.createdAt} />,
      },
      {
        id: "action",
        accessorFn: (row) => row.action,
        header: t("col-action"),
        meta: { label: t("col-action") },
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-sm">{actionLabel(row.original.action)}</span>
            <ChannelBadge channel={row.original.channel} />
            {row.original.serviceMode && (
              <Badge variant="warning">{t("badge-service-mode")}</Badge>
            )}
          </div>
        ),
      },
      {
        id: "entityType",
        accessorFn: (row) => row.entityType,
        header: t("col-entity"),
        meta: { label: t("col-entity") },
        cell: ({ row }) => (
          <div>
            <div className="text-xs text-muted-foreground">
              {row.original.entityType}
            </div>
            {row.original.entityId && (
              <div className="max-w-[220px] truncate font-mono text-[11px]">
                {row.original.entityId}
              </div>
            )}
          </div>
        ),
      },
      {
        id: "actor",
        header: t("col-user"),
        meta: { label: t("col-user") },
        enableSorting: false,
        cell: ({ row }) => (
          <ActorCell
            actor={row.original.actor}
            impersonator={row.original.impersonatedBy}
          />
        ),
      },
    ],
    [t, actionLabel],
  );

  const isFiltered = Boolean(
    filters.action ||
    filters.entityType ||
    filters.entityId ||
    filters.userId ||
    filters.from ||
    filters.to,
  );

  const selectedActor = actors.find((actor) => actor.id === filters.userId);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent>
          <div className="flex flex-wrap items-end gap-3">
            <ActionFilterField
              value={filters.action}
              actions={organizationActions}
              actionLabel={actionLabel}
              onChange={(value) => setFilter("action", value)}
            />
            <TextFilterField
              id="audit-log-entity-type"
              label={t("filter-entity-type")}
              className="sm:w-[130px]"
              value={filters.entityType}
              onCommit={(value) => setFilter("entityType", value)}
            />
            <TextFilterField
              id="audit-log-entity-id"
              label={t("filter-entity-id")}
              className="sm:w-[140px]"
              value={filters.entityId}
              onCommit={(value) => setFilter("entityId", value)}
            />
            {actors.length > 0 && (
              <FilterField
                label={t("filter-user")}
                htmlFor="audit-log-user"
                className="sm:w-[160px]"
              >
                <Select
                  value={filters.userId ?? FILTER_ALL}
                  onValueChange={(value) => setFilter("userId", value)}
                >
                  <SelectTrigger id="audit-log-user" className="w-full">
                    <span className="min-w-0 truncate">
                      {selectedActor?.name ?? t("all")}
                    </span>
                  </SelectTrigger>
                  <SelectContent className="w-auto max-w-(--available-width) min-w-(--anchor-width)">
                    <SelectItem value={FILTER_ALL}>{t("all")}</SelectItem>
                    {actors.map((actor) => (
                      <SelectItem key={actor.id} value={actor.id}>
                        {actor.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FilterField>
            )}
            <DateRangeFilterFields
              from={filters.from}
              to={filters.to}
              onChange={setFilter}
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

      {result.items.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          {t("no-results")}
        </div>
      ) : (
        <>
          <Card className="py-0">
            <CardContent className="p-0">
              <DataTable
                columns={columns}
                data={result.items}
                sorting={sorting}
                onSortingChange={handleSortingChange}
                enableMultiSort={false}
                emptyMessage={t("no-results")}
                columnVisibility={columnVisibility}
                onColumnVisibilityChange={setColumnVisibility}
                renderSubRow={renderChangeDetails}
              />
            </CardContent>
          </Card>
          <AuditLogPagination result={result} update={update} />
        </>
      )}
    </div>
  );
}
