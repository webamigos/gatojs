import type { ReactNode } from "react";

export function SlotDevWrapper({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}): ReactNode {
  if (process.env.NODE_ENV !== "development") {
    return children;
  }
  return (
    <div data-gato-slot={id} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
