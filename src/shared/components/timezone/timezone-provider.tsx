"use client";

import { createContext, useContext } from "react";
import { DEFAULT_TIMEZONE } from "@/shared/lib/timezone";

const TimezoneContext = createContext<string>(DEFAULT_TIMEZONE);

interface TimezoneProviderProps {
  timezone: string;
  children: React.ReactNode;
}

export function TimezoneProvider({
  timezone,
  children,
}: TimezoneProviderProps) {
  return (
    <TimezoneContext.Provider value={timezone}>
      {children}
    </TimezoneContext.Provider>
  );
}

export function useTimezone(): string {
  return useContext(TimezoneContext);
}
