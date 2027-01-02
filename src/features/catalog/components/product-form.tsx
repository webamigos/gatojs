"use client";

import { useTranslations } from "next-intl";
import { FormProvider, set, useForm, type Resolver } from "react-hook-form";
import { toast } from "sonner";
import { buttonVariants } from "@/components/ui/button-variants";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { SelectOption } from "@/shared/lib/options/select-option";
import type { ProductDetails } from "../contracts/catalog.types";
import { createProductCommand } from "../services/commands/create-product-command";
import { updateProductCommand } from "../services/commands/update-product-command";
import { ArchivedVariants } from "./archived-variants";
import { ProductFields } from "./product-form-fields";
import {
  newProductValues,
  savedProductValues,
  wrongProductFields,
  type ProductDefaults,
  type ProductFormValues,
} from "./product-form-values";
import { SectionCard } from "./section-card";
import { useCatalogAction } from "./use-catalog-action";
import { VariantFields } from "./variant-fields";

interface ProductFormProps {
  product?: ProductDetails;
  defaults?: ProductDefaults;
  units: readonly SelectOption[];
  rates: readonly SelectOption[];
}

interface OpenedFormProps extends Omit<ProductFormProps, "defaults"> {
  initial: ProductFormValues;
  onReload: () => void;
  isReloading: boolean;
}

const NO_DEFAULTS: ProductDefaults = { unitId: null, taxRateId: null };

const resolver: Resolver<ProductFormValues> = (values) => {
  const wrong = wrongProductFields(values);
  if (wrong.length === 0) {
    return { values, errors: {} };
  }
  const errors = {};
  wrong.forEach((field) => set(errors, field, { type: "invalid" }));
  return { values: {}, errors };
};

function OpenedForm({
  product,
  initial,
  units,
  rates,
  onReload,
  isReloading,
}: OpenedFormProps) {
  const t = useTranslations("catalog");
  const tc = useTranslations("common");
  const router = useRouter();
  const form = useForm<ProductFormValues>({ resolver, defaultValues: initial });
  const { send, code, isBusy: isSaving, dialog } = useCatalogAction();
  const isBusy = isSaving || isReloading;

  function save(values: ProductFormValues) {
    if (product === undefined) {
      return send(createProductCommand, values, (saved) => {
        toast.success(t("product-created"));
        router.push(`/catalog/products/${saved?.id}`);
      });
    }
    const { id, version } = product;
    return send(updateProductCommand, { id, version, ...values }, () => {
      toast.success(t("product-saved"));
      onReload();
    });
  }

  return (
    <FormProvider {...form}>
      <form
        method="post"
        noValidate
        className="space-y-6"
        onSubmit={form.handleSubmit(save)}
      >
        <SectionCard title={t("section-product")}>
          <ProductFields
            units={units}
            rates={rates}
            savedRate={
              product && {
                value: product.taxRate.id,
                label: product.taxRate.name,
              }
            }
            isLocked={isBusy}
          />
        </SectionCard>
        <VariantFields isLocked={isBusy} onArchived={onReload} />
        <RecordChangedNotice code={code} onReload={onReload} />
        <div className="flex flex-wrap items-center gap-2">
          <BusyButton type="submit" busy={isBusy}>
            {tc("save")}
          </BusyButton>
          {product === undefined && (
            <Link
              href="/catalog/products"
              className={buttonVariants({ variant: "outline" })}
            >
              {tc("cancel")}
            </Link>
          )}
        </div>
      </form>
      {dialog}
    </FormProvider>
  );
}

export function ProductForm({
  product,
  defaults = NO_DEFAULTS,
  units,
  rates,
}: ProductFormProps) {
  const { record, reload, isReloading } = useReloadedRecord(product);
  const archived =
    record?.variants.filter(({ isArchived }) => isArchived) ?? [];

  return (
    <div className="space-y-6">
      <OpenedForm
        key={record?.version}
        product={record}
        initial={
          record === undefined
            ? newProductValues(defaults)
            : savedProductValues(record)
        }
        units={units}
        rates={rates}
        onReload={reload}
        isReloading={isReloading}
      />
      {archived.length > 0 && (
        <ArchivedVariants variants={archived} onRestored={reload} />
      )}
    </div>
  );
}
