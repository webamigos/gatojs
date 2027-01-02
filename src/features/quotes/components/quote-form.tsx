"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Textarea } from "@/components/ui/textarea";
import { Link, useRouter } from "@/i18n/routing";
import { BusyButton } from "@/shared/components/busy-button";
import { RecordChangedNotice } from "@/shared/components/record-changed-notice";
import { useReloadedRecord } from "@/shared/hooks/use-reloaded-record";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { MAX_ITEMS, type QuoteInput } from "../contracts/quote.schemas";
import type {
  FormChoices,
  NewCustomer,
  QuoteDetails,
} from "../contracts/quote.types";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { DiscountForAll } from "./discount-for-all";
import { ItemRow } from "./item-row";
import { LabelledField } from "./labelled-field";
import {
  newItem,
  newQuoteValues,
  readItem,
  savedQuoteValues,
  wrongQuoteFields,
  type ItemFormValues,
  type QuoteFormValues,
} from "./quote-form-values";
import { QuoteHeaderFields } from "./quote-header-fields";
import { SectionCard } from "./section-card";
import { TotalsCard } from "./totals-card";
import { useQuotesAction } from "./use-quotes-action";
import { useTotalsPreview } from "./use-totals-preview";

interface QuoteFormProps {
  quote?: QuoteDetails;
  choices: FormChoices;
  owners: readonly SelectOption[];
  customer?: NewCustomer | null;
}

interface OpenedFormProps extends QuoteFormProps {
  onReload: () => void;
  isReloading: boolean;
}

const TEXTS = [
  { name: "introduction", label: "field-introduction", hint: undefined },
  { name: "terms", label: "field-terms", hint: undefined },
  {
    name: "internalNote",
    label: "field-internal-note",
    hint: "internal-note-hint",
  },
] as const;

function wrongOfRow(wrong: ReadonlySet<string>, index: number): string {
  const prefix = `items.${index}.`;
  return [...wrong]
    .filter((field) => field.startsWith(prefix))
    .map((field) => field.slice(prefix.length))
    .join(",");
}

function useLeaveQuestion(isNeeded: boolean) {
  useEffect(() => {
    if (!isNeeded) {
      return;
    }
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isNeeded]);
}

function OpenedForm({
  quote,
  choices,
  owners,
  customer = null,
  onReload,
  isReloading,
}: OpenedFormProps) {
  const t = useTranslations("quotes");
  const tc = useTranslations("common");
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [refusals, setRefusals] = useState(0);
  const [isSaved, setIsSaved] = useState(false);
  const form = useForm<QuoteFormValues>({
    defaultValues: quote
      ? savedQuoteValues(quote)
      : newQuoteValues(choices, customer),
  });
  const { control, formState, getValues, register, setValue } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const values = useWatch({ control }) as QuoteFormValues;
  const { buyerKind, companyId, currency, items } = values;
  const { send, code, isBusy, dialog } = useQuotesAction();
  const isLocked = isBusy || isReloading || isSaved;
  useLeaveQuestion(formState.isDirty && !isSaved);

  const rowKeys = fields.map(
    ({ id }, index) => `${id}:${items[index]?.variantId ?? ""}`,
  );
  const preview = useTotalsPreview((facts) => {
    const rows = rowKeys.flatMap((rowKey, index) => {
      const item = items[index] && readItem(items[index], facts.get(rowKey));
      return item ? [{ rowKey, item }] : [];
    });
    return rows.length === 0 || currency === null
      ? null
      : {
          rowKeys: rows.map(({ rowKey }) => rowKey),
          input: { companyId, currency, items: rows.map(({ item }) => item) },
          isComplete: rows.length === fields.length,
        };
  });
  const known = rowKeys.map((rowKey) => preview.facts.get(rowKey));
  const wrong =
    refusals > 0 ? wrongQuoteFields(values, known) : new Set<string>();
  const shownCurrency = currency ?? "XXX";

  useEffect(() => {
    if (refusals > 0) {
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
    }
  }, [refusals]);

  const removeRow = useCallback((index: number) => remove(index), [remove]);
  const forgetPrice = useCallback(
    (index: number) => setValue(`items.${index}.unitPrice`, ""),
    [setValue],
  );

  function add(kind: ItemFormValues["kind"]) {
    append(newItem(kind, choices.taxRateId));
  }

  function setAllDiscounts(discountPercent: string) {
    getValues("items").forEach((_item, index) =>
      setValue(`items.${index}.discountPercent`, discountPercent, {
        shouldDirty: true,
      }),
    );
  }

  function save() {
    const typedValues = getValues();
    if (wrongQuoteFields(typedValues, known).size > 0) {
      setRefusals((count) => count + 1);
      return;
    }
    const { items: typed, buyerKind: _buyerKind, ...header } = typedValues;
    const input = {
      ...header,
      items: typed.map((item, index) => readItem(item, known[index])),
    } as QuoteInput;
    if (quote === undefined) {
      void send(createQuoteCommand, input, (saved) => {
        setIsSaved(true);
        toast.success(t("quote-created"));
        router.push(`/quotes/${saved?.id}`);
      });
      return;
    }
    const { id, version } = quote.current;
    void send(updateDraftCommand, { versionId: id, version, ...input }, () => {
      setIsSaved(true);
      toast.success(t("quote-saved"));
      router.push(`/quotes/${quote.id}`);
      router.refresh();
    });
  }

  return (
    <>
      <form
        ref={formRef}
        method="post"
        noValidate
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <SectionCard title={t("section-quote")}>
          <QuoteHeaderFields
            form={form}
            quote={quote}
            customer={quote ?? customer}
            owners={owners}
            buyerKind={buyerKind}
            companyId={companyId}
            wrong={wrong}
            isLocked={isLocked}
          />
        </SectionCard>
        <SectionCard title={t("section-items")}>
          <div className="space-y-6">
            <ol className="divide-y">
              {fields.map((field, index) => (
                <ItemRow
                  key={field.id}
                  control={control}
                  index={index}
                  initial={field}
                  known={known[index]}
                  currency={shownCurrency}
                  taxRates={choices.taxRates}
                  wrongFields={wrongOfRow(wrong, index)}
                  canRemove={fields.length > 1}
                  isLocked={isLocked}
                  onRemove={removeRow}
                  onProductChange={forgetPrice}
                />
              ))}
            </ol>
            <div className="flex flex-wrap items-start justify-between gap-4 border-t pt-4">
              {fields.length < MAX_ITEMS && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isLocked}
                    onClick={() => add("catalog")}
                  >
                    {t("item-add")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isLocked}
                    onClick={() => add("typed")}
                  >
                    {t("item-add-typed")}
                  </Button>
                </div>
              )}
              <DiscountForAll isLocked={isLocked} onSet={setAllDiscounts} />
            </div>
          </div>
        </SectionCard>
        <TotalsCard
          totals={preview.totals}
          currency={shownCurrency}
          code={preview.code}
          isCounting={preview.isCounting}
          isConnectionLost={preview.isConnectionLost}
          onRetry={preview.retry}
        />
        <SectionCard title={t("section-texts")}>
          <div className="space-y-4">
            {TEXTS.map(({ name, label, hint }) => (
              <LabelledField
                key={name}
                label={t(label)}
                hint={hint && t(hint)}
                problem={wrong.has(name) ? t("invalid-long-text") : undefined}
              >
                {(attributes) => (
                  <Textarea
                    {...attributes}
                    rows={4}
                    readOnly={isLocked}
                    {...register(name)}
                  />
                )}
              </LabelledField>
            ))}
          </div>
        </SectionCard>
        <RecordChangedNotice code={code} onReload={onReload} />
        <div className="flex flex-wrap items-center gap-2">
          <BusyButton type="submit" busy={isLocked}>
            {t("save-draft")}
          </BusyButton>
          <Link
            href={quote ? `/quotes/${quote.id}` : "/quotes"}
            className={buttonVariants({ variant: "outline" })}
          >
            {tc("cancel")}
          </Link>
        </div>
      </form>
      {dialog}
    </>
  );
}

export function QuoteForm({ quote, ...lists }: QuoteFormProps) {
  const latest = useMemo(
    () => quote && { version: quote.current.version, quote },
    [quote],
  );
  const { record, reload, isReloading } = useReloadedRecord(latest);
  return (
    <OpenedForm
      key={record?.version}
      quote={record?.quote}
      {...lists}
      onReload={reload}
      isReloading={isReloading}
    />
  );
}
