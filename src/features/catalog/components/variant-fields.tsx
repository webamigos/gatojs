"use client";

import { useTranslations } from "next-intl";
import { useFieldArray, useFormContext } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { MAX_VARIANTS } from "../contracts/product.schemas";
import { archiveVariantCommand } from "../services/commands/archive-variant-command";
import { LabelledField } from "./labelled-field";
import { EMPTY_VARIANT, type ProductFormValues } from "./product-form-values";
import { SectionCard } from "./section-card";

interface VariantFieldsProps {
  isLocked: boolean;
  onArchived: () => void;
}

export function VariantFields({ isLocked, onArchived }: VariantFieldsProps) {
  const t = useTranslations("catalog");
  const {
    control,
    register,
    formState: { errors, isDirty },
  } = useFormContext<ProductFormValues>();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "variants",
    keyName: "key",
  });
  const savedCount = fields.filter(({ id }) => id !== undefined).length;
  const areNamed = fields.length > 1 || fields.some(({ name }) => name !== "");

  return (
    <SectionCard title={areNamed ? t("section-variants") : t("field-code")}>
      <div className="space-y-4">
        <ul className="space-y-4">
          {fields.map(({ key, id, code }, index) => {
            const problems = errors.variants?.[index];
            return (
              <li
                key={key}
                className="flex flex-wrap items-start gap-4 not-last:border-b not-last:pb-4"
              >
                <LabelledField
                  label={t("field-code")}
                  required
                  problem={problems?.code && t("invalid-code")}
                  className="min-w-40 flex-1"
                >
                  {(attributes) => (
                    <Input
                      {...attributes}
                      autoComplete="off"
                      readOnly={isLocked}
                      {...register(`variants.${index}.code`)}
                    />
                  )}
                </LabelledField>
                {areNamed && (
                  <LabelledField
                    label={t("field-variant-name")}
                    required={fields.length > 1}
                    problem={problems?.name && t("invalid-variant-name")}
                    className="min-w-40 flex-1"
                  >
                    {(attributes) => (
                      <Input
                        {...attributes}
                        autoComplete="off"
                        readOnly={isLocked}
                        {...register(`variants.${index}.name`)}
                      />
                    )}
                  </LabelledField>
                )}
                {id === undefined && fields.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-6"
                    disabled={isLocked}
                    aria-label={t("variant-remove", { number: index + 1 })}
                    onClick={() => remove(index)}
                  >
                    {t("remove")}
                  </Button>
                )}
                {id !== undefined && savedCount > 1 && (
                  <div className="mt-6">
                    <ArchiveButton
                      action={archiveVariantCommand}
                      recordId={id}
                      recordLabel={code}
                      description={
                        isDirty
                          ? t("variant-archive-unsaved")
                          : t("variant-archive-effect")
                      }
                      onChanged={onArchived}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {fields.length < MAX_VARIANTS && (
          <Button
            type="button"
            variant="outline"
            disabled={isLocked}
            onClick={() => append(EMPTY_VARIANT)}
          >
            {t("variant-add")}
          </Button>
        )}
      </div>
    </SectionCard>
  );
}
