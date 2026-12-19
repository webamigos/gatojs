"use client";

import { createContext, useContext } from "react";

export interface AuthFormContextValue {
  mode: "sign-in" | "sign-up";
  invitationId?: string;
  collectSignupFields: () => Promise<Record<string, unknown> | null>;
}

const SIGN_IN_CONTEXT: AuthFormContextValue = {
  mode: "sign-in",
  collectSignupFields: async () => ({}),
};

const AuthFormContext = createContext<AuthFormContextValue>(SIGN_IN_CONTEXT);

export const AuthFormContextProvider = AuthFormContext.Provider;

export function useAuthFormContext(): AuthFormContextValue {
  return useContext(AuthFormContext);
}
