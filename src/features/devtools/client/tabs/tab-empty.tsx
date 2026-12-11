import type { ReactNode } from "react";

export function TabEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-24 items-center justify-center text-center">
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  );
}
