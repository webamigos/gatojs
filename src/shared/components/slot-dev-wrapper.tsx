import type { ReactNode } from "react";

export function SlotDevWrapper({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}): ReactNode {
  const isEmpty =
    children === null || children === undefined || children === false;
  if (process.env.NODE_ENV !== "development" || isEmpty) {
    return children;
  }
  return (
    <div data-gato-slot={id} style={{ display: "contents" }}>
      {children}
    </div>
  );
}
