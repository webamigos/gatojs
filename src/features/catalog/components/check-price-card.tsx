"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Link } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { DayField } from "@/shared/components/fields/day-field";
import { DecimalField } from "@/shared/components/fields/decimal-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { formatMoney } from "@/shared/lib/numbers";
import { fetchOptions } from "@/shared/lib/options/fetch-options";
import { previewPriceSchema } from "../contracts/price.schemas";
import type { FoundPrice } from "../contracts/price.types";
import { currencyOptions } from "../currency-options";
import { fetchPrice } from "./fetch-price";
import { LabelledField } from "./labelled-field";
import { SectionCard } from "./section-card";

interface CheckPriceCardProps {
  today: string;
  defaultCurrency: string | null;
}

interface Answer {
  price: FoundPrice;
  currency: string;
}

const searchVariants = fetchOptions("/api/catalog/variants/options");
const searchCompanies = fetchOptions("/api/contacts/companies/options");

function PriceAnswer({ price, currency }: Answer) {
  const t = useTranslations("catalog");
  const locale = useLocale();
  if (price.status !== "priced") {
    return <p>{t(price.status)}</p>;
  }
  return (
    <p className="wrap-anywhere">
      {t.rich("price-answer", {
        price: formatMoney(price.unitPrice, currency, locale),
        name: price.priceListName,
        strong: (text) => <strong className="text-lg">{text}</strong>,
        list: (text) => (
          <Link
            href={`/catalog/price-lists/${price.priceListId}`}
            className="underline underline-offset-4"
          >
            {text}
          </Link>
        ),
      })}
    </p>
  );
}

export function CheckPriceCard({
  today,
  defaultCurrency,
}: CheckPriceCardProps) {
  const t = useTranslations("catalog");
  const te = useTranslations("errors");
  const currencies = currencyOptions(useLocale());
  const [variantId, setVariantId] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [day, setDay] = useState(today);
  const [currency, setCurrency] = useState(defaultCurrency);
  const [wrong, setWrong] = useState<ReadonlySet<unknown>>(new Set());
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const question = useRef(0);

  function change<T>(set: (value: T) => void): (value: T) => void {
    return (value) => {
      question.current += 1;
      set(value);
      setAnswer(null);
    };
  }

  async function check() {
    const { data, error } = previewPriceSchema.safeParse({
      variantId,
      companyId,
      quantity,
      day,
      currency,
    });
    setWrong(new Set(error?.issues.map(({ path }) => path[0])));
    if (data === undefined) {
      return;
    }
    const asked = question.current;
    setIsBusy(true);
    try {
      const result = await fetchPrice(data);
      if (asked !== question.current) {
        return;
      }
      if (result.success) {
        setAnswer({ price: result.price, currency: data.currency });
      } else if (result.code === "catalog.invalid-quantity") {
        setWrong(new Set(["quantity"]));
      } else {
        toast.error(te("generic"));
      }
    } catch {
      if (asked === question.current) {
        toast.error(te("connection"));
      }
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <SectionCard title={t("section-check-price")}>
      <form
        method="post"
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void check();
        }}
      >
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <LabelledField
            label={t("field-product")}
            required
            problem={wrong.has("variantId") ? t("invalid-product") : undefined}
          >
            {(control) => (
              <SearchableSelect
                {...control}
                value={variantId}
                onChange={change(setVariantId)}
                search={searchVariants}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-customer")}
            hint={t("customer-hint")}
            problem={wrong.has("companyId") ? t("invalid-customer") : undefined}
          >
            {(control) => (
              <SearchableSelect
                {...control}
                value={companyId}
                onChange={change(setCompanyId)}
                search={searchCompanies}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-digits")}
            required
            problem={wrong.has("quantity") ? t("invalid-quantity") : undefined}
          >
            {(control) => (
              <DecimalField
                {...control}
                value={quantity}
                onChange={change(setQuantity)}
              />
            )}
          </LabelledField>
          <LabelledField
            label={t("field-day")}
            required
            problem={wrong.has("day") ? t("invalid-day") : undefined}
          >
            {(control) => (
              <DayField {...control} value={day} onChange={change(setDay)} />
            )}
          </LabelledField>
          <LabelledField
            label={t("col-currency")}
            required
            problem={wrong.has("currency") ? t("invalid-currency") : undefined}
          >
            {(control) => (
              <SearchableSelect
                {...control}
                value={currency}
                onChange={change(setCurrency)}
                options={currencies}
              />
            )}
          </LabelledField>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <BusyButton type="submit" variant="outline" busy={isBusy}>
            {t("check-price")}
          </BusyButton>
          <div role="status">{answer && <PriceAnswer {...answer} />}</div>
        </div>
      </form>
    </SectionCard>
  );
}
