"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Copy, KeyRound, Loader2, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { DataTable } from "@/components/ui/data-table";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { useRouter } from "@/i18n/routing";
import { clientModules } from "@/modules.client.generated";
import { PageHeader } from "@/shared/components/page-header";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { useServiceModeAction } from "@/shared/components/service-mode/use-service-mode-action";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import { useRowFocus } from "@/shared/hooks/use-row-focus";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { OperationResult } from "@/shared/types/common";
import type { ApiKeyRow } from "../contracts/api-key.types";
import type { ApiKeyUsageById } from "../contracts/call-log.types";
import {
  createApiKeyCommand,
  deleteApiKeyCommand,
  revokeApiKeyCommand,
} from "../services/commands/api-key-commands";
import { findApiScopeLabel } from "./api-scope-labels";
import { buildApiKeyColumns } from "./api-key-columns";
import { ApiKeyRowActionsContext } from "./api-key-row-actions";

const registry: readonly ModuleDef[] = clientModules;

type ExpiryDays = 30 | 90 | 365 | null;
type ExpiryOptionValue = "30" | "90" | "365" | "never";

const EXPIRY_OPTIONS: {
  value: ExpiryOptionValue;
  days: ExpiryDays;
  labelKey: string;
}[] = [
  { value: "30", days: 30, labelKey: "expiry-30" },
  { value: "90", days: 90, labelKey: "expiry-90" },
  { value: "365", days: 365, labelKey: "expiry-365" },
  { value: "never", days: null, labelKey: "expiry-never" },
];

function expiryOptionValue(days: ExpiryDays): ExpiryOptionValue {
  return days === null ? "never" : (String(days) as ExpiryOptionValue);
}

function expiryDaysOf(value: ExpiryOptionValue): ExpiryDays {
  return EXPIRY_OPTIONS.find((option) => option.value === value)?.days ?? null;
}

const DEFAULT_EXPIRY: ExpiryDays = 90;

const declaredScopes = registry.flatMap(
  (moduleDef) => moduleDef.apiScopes ?? [],
);

export function ApiKeysManager({
  keys,
  usage,
  impersonating,
}: {
  keys: ApiKeyRow[];
  usage: ApiKeyUsageById | null;
  impersonating: boolean;
}) {
  const { refresh } = useRouter();
  const t = useTranslations("api-keys");
  const tu = useTranslations("users");
  const root = useTranslations();
  const locale = useLocale();
  const timeZone = useTimezone();
  const { run, dialog } = useServiceModeAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [formOpen, setFormOpen] = useState(false);
  const [columnVisibility, setColumnVisibility] = useColumnVisibility();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>([]);
  const [expiresInDays, setExpiresInDays] =
    useState<ExpiryDays>(DEFAULT_EXPIRY);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [now] = useState(() => new Date());
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const keyIds = useMemo(() => keys.map(({ id }) => id), [keys]);
  const { regionRef, rowMayLeave } = useRowFocus(keyIds, createButtonRef);

  const scopeLabel = useCallback(
    (scope: string): string => {
      const found = findApiScopeLabel(scope, registry);
      return found ? root(`${found.namespace}.${found.labelKey}`) : scope;
    },
    [root],
  );

  const execute = useCallback(
    async <T,>(
      action: () => Promise<OperationResult<T> | null>,
      onSuccess: (data: T | undefined) => void,
    ) => {
      setBusy(true);
      try {
        const result = await action();
        if (result === null) {
          return;
        }
        if (result.success) {
          onSuccess(result.data);
          refresh();
        } else {
          toast.error(result.error);
        }
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  function handleCreate() {
    return execute(
      () => run(createApiKeyCommand, { name, scopes, expiresInDays }),
      (data) => {
        setSecret(data?.plaintext ?? null);
        setName("");
        setScopes([]);
        setExpiresInDays(DEFAULT_EXPIRY);
        setFormOpen(false);
      },
    );
  }

  const handleRevoke = useCallback(
    async (key: ApiKeyRow) => {
      const confirmed = await confirm({
        title: t("revoke-confirm", { name: key.name }),
        action: t("revoke"),
        destructive: true,
      });
      if (!confirmed) {
        return;
      }
      return execute(
        () => run(revokeApiKeyCommand, { id: key.id }),
        () => toast.success(t("revoked-success")),
      );
    },
    [confirm, execute, run, t],
  );

  const handleDelete = useCallback(
    async (key: ApiKeyRow) => {
      const confirmed = await confirm({
        title: t("delete-confirm", { name: key.name }),
        action: t("delete"),
        destructive: true,
      });
      if (!confirmed) {
        return;
      }
      return execute(
        () => run(deleteApiKeyCommand, { id: key.id }),
        () => {
          toast.success(t("deleted-success"));
          rowMayLeave(key.id, "menu");
        },
      );
    },
    [confirm, execute, rowMayLeave, run, t],
  );

  function toggleScope(scope: string, checked: boolean) {
    setScopes((current) =>
      checked ? [...current, scope] : current.filter((item) => item !== scope),
    );
  }

  async function copySecret(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copy-error"));
    }
  }

  const rowActions = useMemo(
    () => ({
      disabled: busy || impersonating,
      onRevoke: handleRevoke,
      onDelete: handleDelete,
    }),
    [busy, impersonating, handleRevoke, handleDelete],
  );
  const columns = useMemo(
    () =>
      buildApiKeyColumns({
        t,
        scopeLabel,
        locale,
        timeZone,
        now,
        usage,
      }),
    [t, scopeLabel, locale, timeZone, now, usage],
  );

  const canSubmit = name.trim().length > 0 && scopes.length > 0 && !busy;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            {keys.length > 0 && (
              <DataTableColumnVisibility
                columns={columns}
                visibility={columnVisibility}
                onVisibilityChange={setColumnVisibility}
                size="default"
              />
            )}
            <Button
              ref={createButtonRef}
              onClick={() => setFormOpen(true)}
              disabled={impersonating}
            >
              <Plus aria-hidden="true" />
              {t("create")}
            </Button>
          </>
        }
      />

      {impersonating && (
        <p className="text-sm text-muted-foreground">{tu("blocked-hint")}</p>
      )}

      {keys.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          <KeyRound className="mx-auto mb-2 h-8 w-8" />
          {t("empty")}
        </div>
      ) : (
        <Card ref={regionRef} className="py-0">
          <CardContent className="p-0">
            <ApiKeyRowActionsContext value={rowActions}>
              <DataTable
                columns={columns}
                data={keys}
                getRowId={({ id }) => id}
                columnVisibility={columnVisibility}
                onColumnVisibilityChange={setColumnVisibility}
              />
            </ApiKeyRowActionsContext>
          </CardContent>
        </Card>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("create")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="api-key-name">{t("form-name")}</Label>
              <Input
                id="api-key-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                {t("form-scopes")}
              </legend>
              {declaredScopes.map((scope) => {
                const id = `api-key-scope-${scope.key}`;
                const label = scopeLabel(scope.key);
                return (
                  <div key={scope.key} className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      aria-label={label}
                      checked={scopes.includes(scope.key)}
                      onCheckedChange={(checked) =>
                        toggleScope(scope.key, checked)
                      }
                    />
                    <Label htmlFor={id}>{label}</Label>
                  </div>
                );
              })}
            </fieldset>
            <fieldset className="space-y-2">
              <legend
                id="api-key-expiry-legend"
                className="text-sm font-medium"
              >
                {t("form-expiry")}
              </legend>
              <RadioGroup
                aria-labelledby="api-key-expiry-legend"
                name="api-key-expiry"
                value={expiryOptionValue(expiresInDays)}
                onValueChange={(value: ExpiryOptionValue) =>
                  setExpiresInDays(expiryDaysOf(value))
                }
              >
                {EXPIRY_OPTIONS.map((option) => {
                  const id = `api-key-expiry-${option.value}`;
                  return (
                    <div key={id} className="flex items-center gap-2">
                      <RadioGroupItem id={id} value={option.value} />
                      <Label htmlFor={id}>{t(option.labelKey)}</Label>
                    </div>
                  );
                })}
              </RadioGroup>
            </fieldset>
          </div>
          <DialogFooter>
            <Button onClick={handleCreate} disabled={!canSubmit}>
              {busy && <Loader2 className="animate-spin" />}
              {t("submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={secret !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSecret(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("secret-title")}</DialogTitle>
            <DialogDescription>{t("secret-description")}</DialogDescription>
          </DialogHeader>
          {secret !== null && (
            <div className="space-y-3">
              <div className="break-all rounded-md bg-muted p-3 font-mono text-sm">
                {secret}
              </div>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => copySecret(secret)}
              >
                <Copy aria-hidden="true" />
                {t("copy")}
              </Button>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setSecret(null)}>{t("secret-close")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
      {dialog}
    </div>
  );
}
