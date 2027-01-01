"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import { MAX_PRICES_AT_ONCE } from "../contracts/price.schemas";
import type { PriceListDetails, VariantPrices } from "../contracts/price.types";
import { setPricesCommand } from "../services/commands/set-prices-command";
import {
  areStepsChanged,
  hasProblem,
  problemsOfRows,
  rowProblems,
  rowsOf,
  stepsOf,
  type PriceTextRow,
  type RowProblem,
} from "./price-rows";
import { useCatalogAction } from "./use-catalog-action";
import { VariantPriceRows } from "./variant-price-rows";

interface PricesEditorProps {
  list: PriceListDetails;
  variants: readonly VariantPrices[];
  onDirtyChange: (isDirty: boolean) => void;
}

interface OpenedEditorProps extends PricesEditorProps {
  onReload: () => void;
  isReloading: boolean;
}

type ById<T> = Readonly<Record<string, T>>;

function OpenedEditor({
  list: { id, version, currency },
  variants,
  onReload,
  isReloading,
  onDirtyChange,
}: OpenedEditorProps) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const { send, code, isBusy: isSaving, dialog } = useCatalogAction();
  const isBusy = isSaving || isReloading;
  const [typed, setTyped] = useState<ById<PriceTextRow[]>>({});
  const [problems, setProblems] = useState<ById<RowProblem[]>>({});
  const [isTyping, setIsTyping] = useState(false);
  const changed = variants.filter(
    ({ variantId, steps }) =>
      variantId in typed && areStepsChanged(steps, typed[variantId]),
  );

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  function change(
    variant: VariantPrices,
    before: readonly PriceTextRow[],
    rows: PriceTextRow[],
  ) {
    const next = { ...typed, [variant.variantId]: rows };
    setTyped(next);
    setProblems({
      ...problems,
      [variant.variantId]: problemsOfRows(
        problems[variant.variantId] ?? [],
        before,
        rows,
      ),
    });
    onDirtyChange(
      variants.some(
        ({ variantId, steps }) =>
          variantId in next && areStepsChanged(steps, next[variantId]),
      ),
    );
  }

  function save() {
    const found = Object.fromEntries(
      changed.map(({ variantId, quantityDigits }) => [
        variantId,
        rowProblems(typed[variantId], quantityDigits),
      ]),
    );
    setProblems(found);
    if (Object.values(found).some(hasProblem)) {
      toast.error(t("prices-wrong"));
      return;
    }
    const prices = changed.map(({ variantId }) => ({
      variantId,
      steps: stepsOf(typed[variantId]),
    }));
    if (prices.flatMap(({ steps }) => steps).length > MAX_PRICES_AT_ONCE) {
      toast.error(t("prices-too-many", { count: MAX_PRICES_AT_ONCE }));
      return;
    }
    void send(
      setPricesCommand,
      { priceListId: id, version, variants: prices },
      () => {
        toast.success(t("prices-saved"));
        onReload();
      },
    );
  }

  function undo() {
    setTyped({});
    setProblems({});
    onDirtyChange(false);
  }

  return (
    <form
      method="post"
      noValidate
      onInput={() => setIsTyping(true)}
      onBlur={() => setIsTyping(false)}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="divide-y">
        {variants.map((variant) => {
          const rows = typed[variant.variantId] ?? rowsOf(variant.steps);
          return (
            <VariantPriceRows
              key={variant.variantId}
              variant={variant}
              currency={currency}
              rows={rows}
              problems={problems[variant.variantId] ?? []}
              isLocked={isBusy}
              onChange={(next) => change(variant, rows, next)}
            />
          );
        })}
      </div>
      <RecordChangedNotice code={code} onReload={onReload} />
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-card py-4">
        {/* WHY: a field gives its value on blur, and a click on a disabled button does not take the focus from it. */}
        <BusyButton
          type="submit"
          busy={isBusy}
          disabled={changed.length === 0 && !isTyping}
        >
          {tc("save")}
        </BusyButton>
        {changed.length > 0 && (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={undo}
            >
              {t("prices-undo")}
            </Button>
            <p className="text-sm text-muted-foreground">
              {t("prices-unsaved")}
            </p>
          </>
        )}
      </div>
      {dialog}
    </form>
  );
}

export function PricesEditor({
  list,
  variants,
  onDirtyChange,
}: PricesEditorProps) {
  const latest = useMemo(
    () => ({ version: list.version, list, variants }),
    [list, variants],
  );
  const { record, reload, isReloading } = useReloadedRecord(latest);
  return (
    <OpenedEditor
      key={record.version}
      list={record.list}
      variants={record.variants}
      onReload={() => {
        onDirtyChange(false);
        reload();
      }}
      isReloading={isReloading}
      onDirtyChange={onDirtyChange}
    />
  );
}
