"use client";

import { useMemo, useRef, useState } from "react";
import { Plus, Webhook } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { PageHeader } from "@/shared/components/page-header";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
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
  const tu = useTranslations("users");
  const locale = useLocale();
  const timeZone = useTimezone();
  const addButton = useRef<HTMLButtonElement>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const columns = useMemo(
    () => buildEndpointColumns({ t, locale, timeZone }),
    [t, locale, timeZone],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button
            ref={addButton}
            onClick={() => setFormOpen(true)}
            disabled={impersonating}
          >
            <Plus aria-hidden="true" />
            {t("add")}
          </Button>
        }
      />

      {impersonating && (
        <p className="text-sm text-muted-foreground">{tu("blocked-hint")}</p>
      )}

      {endpoints.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          <Webhook className="mx-auto mb-2 h-8 w-8" aria-hidden="true" />
          {t("empty")}
        </div>
      ) : (
        <DataTable columns={columns} data={endpoints} />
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
