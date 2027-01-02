"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PercentField } from "@/shared/components/fields/percent-field";
import { discountSchema } from "../contracts/quote.schemas";
import { LabelledField } from "./labelled-field";

interface DiscountForAllProps {
  isLocked: boolean;
  onSet: (discountPercent: string) => void;
}

export function DiscountForAll({ isLocked, onSet }: DiscountForAllProps) {
  const t = useTranslations("quotes");
  const [percent, setPercent] = useState("");
  const [isWrong, setIsWrong] = useState(false);

  function apply() {
    const { data } = discountSchema.safeParse(percent);
    setIsWrong(data === undefined);
    if (data !== undefined) {
      onSet(data);
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-2">
      <LabelledField
        label={t("discount-for-all")}
        problem={isWrong ? t("invalid-discount") : undefined}
        className="w-40"
      >
        {(attributes) => (
          <PercentField
            {...attributes}
            value={percent}
            onChange={setPercent}
            readOnly={isLocked}
          />
        )}
      </LabelledField>
      <Button
        type="button"
        variant="outline"
        className="mt-6"
        disabled={isLocked}
        onClick={apply}
      >
        {t("discount-for-all-set")}
      </Button>
    </div>
  );
}
