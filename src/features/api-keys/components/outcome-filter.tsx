"use client";

import type { TransitionStartFunction } from "react";
import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { usePathname, useRouter } from "@/i18n/routing";
import {
  CALL_OUTCOMES,
  type CallOutcome,
} from "@/shared/lib/call-log/call-record";

const ALL = "all";
// WHY: only a call of a signed-in user can be a denied change, never a call with an API key.
const OFFERED_OUTCOMES = CALL_OUTCOMES.filter(
  (outcome) => outcome !== "mutation_denied",
);

interface OutcomeFilterProps {
  outcome: CallOutcome | null;
  startNavigation: TransitionStartFunction;
}

export function OutcomeFilter({
  outcome,
  startNavigation,
}: OutcomeFilterProps) {
  const t = useTranslations("api-keys");
  const router = useRouter();
  const pathname = usePathname();

  function choose(next: string | null) {
    const address =
      next === null || next === ALL ? pathname : `${pathname}?outcome=${next}`;
    startNavigation(() => router.push(address));
  }

  return (
    <Select value={outcome ?? ALL} onValueChange={choose}>
      <SelectTrigger className="w-44" aria-label={t("filter-outcome")}>
        <span className="min-w-0 truncate">
          {outcome === null ? t("filter-all") : t(`outcome-${outcome}`)}
        </span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t("filter-all")}</SelectItem>
        {OFFERED_OUTCOMES.map((option) => (
          <SelectItem key={option} value={option}>
            {t(`outcome-${option}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
