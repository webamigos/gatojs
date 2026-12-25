import { useState } from "react";
import { hasOAuthRequest, isSignatureRefused } from "../lib/oauth-continuation";
import { usePageQuery } from "./use-page-query";

export interface OAuthRequestState {
  waiting: boolean;
  expired: boolean;
  noteExpired: (error: object) => boolean;
  clearExpired: () => void;
}

export function useOAuthRequest(): OAuthRequestState {
  const waiting = hasOAuthRequest(usePageQuery());
  const [refused, setRefused] = useState(false);

  function noteExpired(error: object): boolean {
    const expired = waiting && isSignatureRefused(error);
    setRefused(expired);
    return expired;
  }

  return {
    waiting,
    expired: waiting && refused,
    noteExpired,
    clearExpired: () => setRefused(false),
  };
}
