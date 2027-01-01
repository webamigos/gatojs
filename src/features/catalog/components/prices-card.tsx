"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/shared/components/list/list-pagination";
import { ListRegion } from "@/shared/components/list/list-region";
import { SearchField } from "@/shared/components/list/search-field";
import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import type { PaginatedResult } from "@/shared/types/common";
import type { PriceFilters } from "../contracts/price-list.schemas";
import type { PriceListDetails, VariantPrices } from "../contracts/price.types";
import { PricesEditor } from "./prices-editor";
import { SectionCard } from "./section-card";
import { StepsList } from "./steps-list";

interface PricesCardProps {
  list: PriceListDetails;
  result: PaginatedResult<VariantPrices>;
  filters: PriceFilters;
  canEdit: boolean;
}

export function PricesCard({
  list,
  result,
  filters: { search, missing },
  canEdit,
}: PricesCardProps) {
  const t = useTranslations("catalog");
  const { update, setFilter, isPending } = useListUrlParams(
    `/catalog/price-lists/${list.id}`,
  );
  const [isDirty, setIsDirty] = useState(false);
  const isFiltered = search !== undefined || missing;

  return (
    <SectionCard title={t("section-prices")}>
      <div className="space-y-4">
        {!isDirty && (
          <div className="flex flex-wrap items-center gap-2">
            <SearchField
              label={t("products-search")}
              value={search}
              update={update}
            />
            <Button
              type="button"
              variant={missing ? "secondary" : "outline"}
              aria-pressed={missing}
              onClick={() => setFilter("missing", missing ? undefined : "true")}
            >
              {t("filter-missing")}
            </Button>
          </div>
        )}
        <ListRegion label={t("section-prices")} isPending={isPending}>
          {result.totalItems === 0 && (
            <p className="text-sm text-muted-foreground">
              {isFiltered ? t("products-none-found") : t("products-empty-view")}
            </p>
          )}
          {result.totalItems > 0 && canEdit && (
            <PricesEditor
              key={result.items.map(({ variantId }) => variantId).join()}
              list={list}
              variants={result.items}
              onDirtyChange={setIsDirty}
            />
          )}
          {result.totalItems > 0 && !canEdit && (
            <ul className="divide-y" aria-label={t("section-prices")}>
              {result.items.map(({ variantId, code, name, steps }) => (
                <li
                  key={variantId}
                  className="flex flex-wrap items-start justify-between gap-2 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium wrap-anywhere">{name}</p>
                    <p className="text-sm wrap-anywhere text-muted-foreground">
                      {code}
                    </p>
                  </div>
                  <StepsList steps={steps} currency={list.currency} />
                </li>
              ))}
            </ul>
          )}
          {result.totalItems > 0 && !isDirty && (
            <ListPagination result={result} update={update} />
          )}
        </ListRegion>
      </div>
    </SectionCard>
  );
}
