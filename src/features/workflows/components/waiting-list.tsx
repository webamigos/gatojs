"use client";

import { useMemo } from "react";
import { ClipboardCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { InlineAlert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import type { WaitingRows } from "../contracts/waiting.types";
import { buildWaitingColumns } from "./waiting-columns";

export function WaitingList({ rows, limited, incomplete }: WaitingRows) {
  const t = useTranslations("workflows");
  const columns = useMemo(() => buildWaitingColumns(t), [t]);

  if (rows.length === 0 && !limited && !incomplete) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        <ClipboardCheck className="mx-auto mb-2 h-8 w-8" aria-hidden="true" />
        {t("waiting-empty")}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {incomplete && (
        <InlineAlert variant="warning" title={t("waiting-incomplete")} />
      )}
      {rows.length > 0 && (
        <Card className="py-0">
          <CardContent className="p-0">
            <DataTable
              aria-label={t("waiting-title")}
              columns={columns}
              data={rows}
              enableSorting={false}
              getRowId={({ workflow, recordId }) => `${workflow} ${recordId}`}
            />
          </CardContent>
        </Card>
      )}
      {limited && (
        <p className="text-sm text-muted-foreground">{t("waiting-limited")}</p>
      )}
    </div>
  );
}
