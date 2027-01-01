"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/routing";
import { useConfirmDialog } from "@/shared/components/use-confirm-dialog";
import type { UnitView } from "../contracts/catalog.types";
import { deleteUnitCommand } from "../services/commands/delete-unit-command";
import { SectionCard } from "./section-card";
import { UnitDialog } from "./unit-dialog";
import { useCatalogAction } from "./use-catalog-action";

interface UnitsCardProps {
  units: readonly UnitView[];
  canEdit: boolean;
}

export function UnitsCard({ units, canEdit }: UnitsCardProps) {
  const t = useTranslations("catalog");
  const router = useRouter();
  const { send, isBusy, dialog } = useCatalogAction();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [opened, setOpened] = useState<{ unit?: UnitView } | null>(null);

  async function remove({ id, name }: UnitView) {
    const isSure = await confirm({
      title: t("unit-delete-title", { name }),
      action: t("delete"),
      destructive: true,
    });
    if (isSure) {
      await send(deleteUnitCommand, { id }, () => {
        toast.success(t("unit-deleted"));
        router.refresh();
      });
    }
  }

  return (
    <SectionCard
      title={t("section-units")}
      action={
        canEdit && (
          <Button type="button" variant="outline" onClick={() => setOpened({})}>
            {t("unit-add")}
          </Button>
        )
      }
    >
      {units.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("units-empty")}</p>
      ) : (
        <ul className="divide-y" aria-label={t("section-units")}>
          {units.map((unit) => (
            <li
              key={unit.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">{unit.name}</p>
                <p className="text-sm text-muted-foreground">
                  {t(`digits-${unit.quantityDigits as 0 | 1 | 2 | 3}`)}
                </p>
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={t("change-of", { name: unit.name })}
                    onClick={() => setOpened({ unit })}
                  >
                    {t("change")}
                  </Button>
                  {!unit.isUsed && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isBusy}
                      aria-label={t("delete-of", { name: unit.name })}
                      onClick={() => void remove(unit)}
                    >
                      {t("delete")}
                    </Button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {opened !== null && (
        <UnitDialog unit={opened.unit} onClose={() => setOpened(null)} />
      )}
      {confirmDialog}
      {dialog}
    </SectionCard>
  );
}
