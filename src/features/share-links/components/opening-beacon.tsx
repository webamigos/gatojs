"use client";

import { useEffect, useRef } from "react";
import { recordOpening } from "../services/commands/record-opening";

interface OpeningBeaconProps {
  token: string;
  target: string;
}

// WHY: a browser that lost the connection cannot save the opening, and the visitor can do nothing
// about it. The server writes its own failures to the log.
function ignoreLostConnection(): void {}

export function OpeningBeacon({ token, target }: OpeningBeaconProps) {
  const isSent = useRef(false);

  useEffect(() => {
    if (!isSent.current) {
      isSent.current = true;
      recordOpening({ token, target }).catch(ignoreLostConnection);
    }
  }, [token, target]);

  return null;
}
