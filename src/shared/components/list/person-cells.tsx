import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

interface PersonNameCellProps {
  name: string;
  email: string;
  avatar?: ReactNode;
  note?: ReactNode;
  badge?: ReactNode;
  textClassName?: string;
}

export function PersonNameCell({
  name,
  email,
  avatar,
  note,
  badge,
  textClassName,
}: PersonNameCellProps) {
  return (
    <span className="flex items-center gap-3">
      {avatar}
      <span className={cn("block max-w-36 min-w-0 sm:max-w-56", textClassName)}>
        <span className="flex font-medium">
          <span className="truncate" title={name}>
            {name}
          </span>
          {note}
        </span>
        <span
          className="block truncate text-xs text-muted-foreground xl:hidden"
          title={email}
        >
          {email}
        </span>
        {badge}
      </span>
    </span>
  );
}

export function PersonEmailCell({ email }: { email: string }) {
  return (
    <span
      className="block max-w-64 truncate text-sm text-muted-foreground"
      title={email}
    >
      {email}
    </span>
  );
}
