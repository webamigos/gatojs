"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ColumnVisibility } from "@/shared/lib/list/column-visibility";

const SavedColumnVisibilityContext = createContext<
  Record<string, ColumnVisibility>
>({});

interface ColumnVisibilityProviderProps {
  saved: Record<string, ColumnVisibility>;
  children: ReactNode;
}

export function ColumnVisibilityProvider({
  saved,
  children,
}: ColumnVisibilityProviderProps) {
  return (
    <SavedColumnVisibilityContext value={saved}>
      {children}
    </SavedColumnVisibilityContext>
  );
}

export function useSavedColumnVisibility(
  storageKey?: string,
): ColumnVisibility | undefined {
  const saved = useContext(SavedColumnVisibilityContext);
  return storageKey !== undefined && Object.hasOwn(saved, storageKey)
    ? saved[storageKey]
    : undefined;
}
