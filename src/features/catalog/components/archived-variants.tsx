"use client";

import { useTranslations } from "next-intl";
import { RestoreButton } from "@/shared/components/archive/restore-button";
import type { VariantView } from "../contracts/catalog.types";
import { restoreVariantCommand } from "../services/commands/restore-variant-command";
import { SectionCard } from "./section-card";

interface ArchivedVariantsProps {
  variants: readonly VariantView[];
  onRestored: () => void;
}

export function ArchivedVariants({
  variants,
  onRestored,
}: ArchivedVariantsProps) {
  const t = useTranslations("catalog");
  return (
    <SectionCard title={t("section-archived-variants")}>
      <ul className="divide-y" aria-label={t("section-archived-variants")}>
        {variants.map(({ id, code, name }) => (
          <li
            key={id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span className="min-w-0 wrap-anywhere">
              {[code, name].filter(Boolean).join(" · ")}
            </span>
            <RestoreButton
              action={restoreVariantCommand}
              recordId={id}
              recordLabel={code}
              onChanged={onRestored}
            />
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
