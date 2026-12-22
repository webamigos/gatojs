"use client";

import { useMemo, useRef, useState } from "react";
import { Plus, Webhook } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { PageHeader } from "@/shared/components/page-header";
import type {
  WebhookEndpointRow,
  WebhookEventOption,
} from "../contracts/webhook.types";
import { CreateEndpointDialog } from "./create-endpoint-dialog";
import { SecretDialog } from "./secret-dialog";
import { buildEndpointColumns } from "./webhook-endpoint-columns";

interface WebhookEndpointsTableProps {
  endpoints: WebhookEndpointRow[];
  events: WebhookEventOption[];
  impersonating: boolean;
}

export function WebhookEndpointsTable({
  endpoints,
  events,
  impersonating,
}: WebhookEndpointsTableProps) {
  const t = useTranslations("webhooks");
  const addButton = useRef<HTMLButtonElement>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [columnVisibility, setColumnVisibility] = useColumnVisibility();
  const columns = useMemo(() => buildEndpointColumns(t), [t]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            {endpoints.length > 0 && (
              <DataTableColumnVisibility
                columns={columns}
                visibility={columnVisibility}
                onVisibilityChange={setColumnVisibility}
                size="default"
              />
            )}
            <Button
              ref={addButton}
              onClick={() => setFormOpen(true)}
              disabled={impersonating}
            >
              <Plus aria-hidden="true" />
              {t("add")}
            </Button>
          </>
        }
      />

      {impersonating && (
        <p className="text-sm text-muted-foreground">{t("add-blocked")}</p>
      )}

      {endpoints.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          <Webhook className="mx-auto mb-2 h-8 w-8" aria-hidden="true" />
          {t("empty")}
        </div>
      ) : (
        <Card className="py-0">
          <CardContent className="p-0">
            <DataTable
              columns={columns}
              data={endpoints}
              getRowId={({ id }) => id}
              columnVisibility={columnVisibility}
              onColumnVisibilityChange={setColumnVisibility}
            />
          </CardContent>
        </Card>
      )}

      <CreateEndpointDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        events={events}
        onCreated={setSecret}
      />
      <SecretDialog
        secret={secret}
        onClose={() => setSecret(null)}
        returnFocusTo={addButton}
      />
    </div>
  );
}
