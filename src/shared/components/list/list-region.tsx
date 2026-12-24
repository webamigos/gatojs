import type { ReactNode, Ref } from "react";
import { cn } from "@/shared/lib/utils";

interface ListRegionProps {
  label?: string;
  isPending: boolean;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}

export function ListRegion({
  label,
  isPending,
  ref,
  children,
}: ListRegionProps) {
  const focusTarget = label && {
    role: "region",
    "aria-label": label,
    tabIndex: -1,
  };

  return (
    <div
      ref={ref}
      {...focusTarget}
      aria-busy={isPending}
      className={cn(
        "space-y-4 transition-opacity",
        label &&
          "rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        isPending && "opacity-60",
      )}
    >
      {children}
    </div>
  );
}
