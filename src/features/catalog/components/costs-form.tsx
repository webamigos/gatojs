"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { BusyButton } from "@/shared/components/busy-button";
import { MoneyField } from "@/shared/components/fields/money-field";
import { PercentField } from "@/shared/components/fields/percent-field";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import { costSchema } from "../contracts/cost.schemas";
import type { ProductCosts, VariantCostView } from "../contracts/cost.types";
import { marginPercentSchema } from "../contracts/settings.schemas";
import { setCostsCommand } from "../services/commands/set-costs-command";
import { LabelledField } from "./labelled-field";
import { useCatalogAction } from "./use-catalog-action";
import { useMarginHint } from "./use-margin-hint";

interface CostsFormProps {
  costs: ProductCosts;
  currency: string;
}

interface OpenedCostsProps extends CostsFormProps {
  variants: readonly VariantCostView[];
  onReload: () => void;
  isReloading: boolean;
}

function textsOf(
  variants: readonly VariantCostView[],
): ReadonlyMap<string, string> {
  return new Map(
    variants.map(({ variantId, cost }) => [variantId, cost ?? ""]),
  );
}

function OpenedCosts({
  costs,
  currency,
  variants,
  onReload,
  isReloading,
}: OpenedCostsProps) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const marginHint = useMarginHint(costs.defaultMinMarginPercent);
  const { send, code, isBusy: isSaving, dialog } = useCatalogAction();
  const isBusy = isSaving || isReloading;
  const [texts, setTexts] = useState(() => textsOf(costs.variants));
  const [margin, setMargin] = useState(costs.minMarginPercent ?? "");
  const [wrongCosts, setWrongCosts] = useState<ReadonlySet<string>>(new Set());
  const [isMarginWrong, setIsMarginWrong] = useState(false);

  function costText(variantId: string): string {
    return texts.get(variantId) ?? textsOf(variants).get(variantId) ?? "";
  }

  function save() {
    const typed = variants.map(({ variantId }) => ({
      variantId,
      cost: costText(variantId),
    }));
    const wrong = typed.filter(
      ({ cost }) => !costSchema.safeParse(cost).success,
    );
    const isMarginRight = marginPercentSchema.safeParse(margin).success;
    setWrongCosts(new Set(wrong.map(({ variantId }) => variantId)));
    setIsMarginWrong(!isMarginRight);
    if (wrong.length === 0 && isMarginRight) {
      const { productId, version } = costs;
      const input = {
        productId,
        version,
        minMarginPercent: margin,
        variants: typed,
      };
      void send(setCostsCommand, input, () => {
        toast.success(t("costs-saved"));
        onReload();
      });
    }
  }

  return (
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {variants.map(({ variantId, code: variantCode, name }) => (
          <LabelledField
            key={variantId}
            label={
              variants.length === 1
                ? t("field-cost")
                : t("cost-of", { name: name ?? variantCode })
            }
            hint={costText(variantId) === "" ? t("no-cost") : undefined}
            problem={wrongCosts.has(variantId) ? t("invalid-cost") : undefined}
          >
            {(control) => (
              <MoneyField
                {...control}
                currency={currency}
                value={costText(variantId)}
                onChange={(text) =>
                  setTexts((current) => new Map(current).set(variantId, text))
                }
                readOnly={isBusy}
              />
            )}
          </LabelledField>
        ))}
        <LabelledField
          label={t("field-product-margin")}
          hint={marginHint}
          problem={isMarginWrong ? t("invalid-margin") : undefined}
        >
          {(control) => (
            <PercentField
              {...control}
              value={margin}
              onChange={setMargin}
              readOnly={isBusy}
            />
          )}
        </LabelledField>
      </div>
      <RecordChangedNotice code={code} onReload={onReload} />
      <BusyButton type="submit" busy={isBusy}>
        {tc("save")}
      </BusyButton>
      {dialog}
    </form>
  );
}

// WHY: the variants come from the newest answer, because the product form above adds and archives
// them. The amounts stay as they were opened, so a refresh never replaces what a person has typed.
// A variant back from the archive comes with its saved cost.
export function CostsForm({ costs, currency }: CostsFormProps) {
  const latest = useMemo(
    () => ({ version: costs.version ?? "", costs }),
    [costs],
  );
  const { record, reload, isReloading } = useReloadedRecord(latest);
  return (
    <OpenedCosts
      key={record.version}
      costs={record.costs}
      currency={currency}
      variants={costs.variants}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
