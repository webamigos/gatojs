"use client";

import { useEffect, useRef, useState } from "react";
import { Activity } from "lucide-react";
import { useTranslations } from "next-intl";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable, type ColumnDef } from "@/components/ui/data-table";
import type { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { BusyButton } from "@/shared/components/busy-button";
import {
  useLogPages,
  type LoadOlder,
} from "@/shared/components/log-pages/use-log-pages";
import type {
  ApiKeyCallPage,
  ApiKeyCallRow,
} from "../contracts/call-log.types";
import { callTimeId } from "./api-key-call-columns";

type ColumnVisibility = ReturnType<typeof useColumnVisibility>;

interface ApiKeyCallsProps {
  calls: ApiKeyCallPage;
  emptyText: string;
  columns: ColumnDef<ApiKeyCallRow>[];
  columnVisibility: ColumnVisibility[0];
  onColumnVisibilityChange: ColumnVisibility[1];
  loadOlder: LoadOlder<ApiKeyCallRow>;
}

export function ApiKeyCalls({
  calls,
  emptyText,
  columns,
  columnVisibility,
  onColumnVisibilityChange,
  loadOlder,
}: ApiKeyCallsProps) {
  const t = useTranslations("api-keys");
  const { items, nextCursor, loading, loadNext } = useLogPages(
    calls,
    loadOlder,
  );
  const loadButton = useRef<HTMLButtonElement>(null);
  const [rowToFocus, setRowToFocus] = useState<{ id: string } | null>(null);

  useEffect(() => {
    if (rowToFocus !== null) {
      document.getElementById(callTimeId(rowToFocus.id))?.focus();
    }
  }, [rowToFocus]);

  function moveFocusFromLoadButton(id: string | undefined) {
    if (id !== undefined && document.activeElement === loadButton.current) {
      setRowToFocus({ id });
    }
  }

  if (items.length === 0) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        <Activity className="mx-auto mb-2 h-8 w-8" aria-hidden="true" />
        {emptyText}
      </div>
    );
  }

  return (
    <>
      <Card className="py-0">
        <CardContent className="p-0">
          <DataTable
            aria-label={t("calls")}
            columns={columns}
            data={items}
            getRowId={({ id }) => id}
            enableSorting={false}
            columnVisibility={columnVisibility}
            onColumnVisibilityChange={onColumnVisibilityChange}
          />
        </CardContent>
      </Card>
      {nextCursor !== null && (
        <div className="flex justify-center">
          <BusyButton
            ref={loadButton}
            variant="outline"
            busy={loading}
            onClick={() => loadNext(nextCursor, moveFocusFromLoadButton)}
          >
            {t("load-older")}
          </BusyButton>
        </div>
      )}
    </>
  );
}
