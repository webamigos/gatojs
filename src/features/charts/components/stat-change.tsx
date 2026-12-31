import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/shared/lib/utils";
import type { Change } from "../change";
import { formatValue } from "../format-value";

export type GoodDirection = "up" | "down" | "none";

const ARROWS = { up: "↑", down: "↓" } as const;
const MUTED = "text-muted-foreground";
const GOOD =
  "text-[color-mix(in_oklab,var(--success),black_30%)] dark:text-[color-mix(in_oklab,var(--success),white_15%)]";
const BAD = "text-destructive";

function colorOf(change: Change, goodDirection: GoodDirection): string {
  const hasDirection = change.kind === "up" || change.kind === "down";
  if (!hasDirection || goodDirection === "none") {
    return MUTED;
  }
  return change.kind === goodDirection ? GOOD : BAD;
}

export function StatChange({
  change,
  goodDirection,
}: {
  change: Change;
  goodDirection: GoodDirection;
}) {
  const t = useTranslations("charts");
  const locale = useLocale();
  const className = cn("text-sm", colorOf(change, goodDirection));

  if (change.kind === "none" || change.kind === "same") {
    return <p className={className}>{t(`change-${change.kind}`)}</p>;
  }
  const percent = formatValue(change.percent, { kind: "percent" }, locale);
  return (
    <p className={className}>
      <span aria-hidden="true">{`${ARROWS[change.kind]} ${percent}`}</span>
      <span className="sr-only">{t(`change-${change.kind}`, { percent })}</span>
    </p>
  );
}
