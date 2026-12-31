import { cn } from "@/shared/lib/utils";

export function ColorMark({
  color,
  isHollow = false,
}: {
  color: string;
  isHollow?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2.5 shrink-0 rounded-[3px] border-2",
        isHollow && "opacity-60",
      )}
      style={{
        borderColor: `var(${color})`,
        backgroundColor: isHollow ? "transparent" : `var(${color})`,
      }}
    />
  );
}
