"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { connectErrorKey, type ConnectError } from "./connect-error";

export type ConnectStep = () => Promise<string | null>;

export function useConnectStep() {
  const t = useTranslations();
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pressedButton = useRef<HTMLElement | null>(null);

  // WHY: a disabled button loses the focus, so a refusal gives it back to the pressed button.
  useEffect(() => {
    if (error !== null) {
      pressedButton.current?.focus();
    }
  }, [error]);

  async function run(button: HTMLElement, step: ConnectStep): Promise<boolean> {
    pressedButton.current = button;
    setLocked(true);
    setError(null);
    let refusal: string | null;
    try {
      refusal = await step();
    } catch {
      refusal = t("errors.connection");
    }
    // WHY: after an accepted step the auth client opens the next page, so the buttons stay locked.
    if (refusal !== null) {
      setError(refusal);
      setLocked(false);
    }
    return refusal === null;
  }

  function refusalText(refused: ConnectError | null): string | null {
    return refused && t(connectErrorKey(refused));
  }

  return { locked, error, run, refusalText };
}
