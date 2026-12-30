"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { authClient } from "@/shared/lib/auth/client";
import { safeNextPath } from "@/shared/lib/auth/safe-next-path";
import { Button } from "@/components/ui/button";
import { knownMagicLinkErrorMessage } from "../lib/magic-link-error";
import { OAuthRequestExpired } from "./oauth-request-expired";
import { useOAuthRequest } from "./use-oauth-request";

export interface MagicLinkRequestProps {
  next?: string;
  expiresInMinutes: number;
  readEmail: () => Promise<string | null>;
  primary?: boolean;
  children?: ReactNode;
  onSentChange?: (sent: boolean) => void;
}

const RESEND_DELAY_SECONDS = 60;
const TICK_MS = 1000;
const TOO_MANY_REQUESTS = 429;

type RequestOutcome = "sent" | "failed";

function useResendCountdown(): {
  secondsLeft: number;
  restart: () => void;
} {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const counting = secondsLeft > 0;

  useEffect(() => {
    if (!counting) {
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((seconds) => Math.max(0, seconds - 1));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [counting]);

  return {
    secondsLeft,
    restart: () => setSecondsLeft(RESEND_DELAY_SECONDS),
  };
}

export function MagicLinkRequest({
  next,
  expiresInMinutes,
  readEmail,
  primary,
  children,
  onSentChange,
}: MagicLinkRequestProps) {
  const t = useTranslations("auth");
  const te = useTranslations("errors");
  const tAll = useTranslations();
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const countdown = useResendCountdown();
  const oauthRequest = useOAuthRequest();
  const expiredNotice = oauthRequest.expired ? <OAuthRequestExpired /> : null;

  function requestErrorText(error: { status: number; code?: string }): string {
    if (error.status === TOO_MANY_REQUESTS) {
      return t("error-magic-link-rate-limited");
    }
    const known = knownMagicLinkErrorMessage(error.code);
    return known ? tAll(known.key) : te("connection");
  }

  async function requestLink(address: string): Promise<RequestOutcome> {
    setSending(true);
    oauthRequest.clearExpired();
    try {
      const result = await authClient.signIn.magicLink({
        email: address,
        callbackURL: safeNextPath(next),
      });
      if (result.error) {
        if (!oauthRequest.noteExpired(result.error)) {
          toast.error(requestErrorText(result.error));
        }
        return "failed";
      }
      countdown.restart();
      return "sent";
    } catch {
      toast.error(te("connection"));
      return "failed";
    } finally {
      setSending(false);
    }
  }

  async function onRequest() {
    if (sending) {
      return;
    }
    const email = await readEmail();
    if (email !== null && (await requestLink(email)) === "sent") {
      setSentTo(email);
      onSentChange?.(true);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void onRequest();
  }

  function onChangeEmail() {
    setSentTo(null);
    onSentChange?.(false);
  }

  if (sentTo === null) {
    const requestButton = (
      <Button
        type={primary ? "submit" : "button"}
        variant={primary ? "default" : "outline"}
        className="w-full"
        disabled={sending}
        onClick={primary ? undefined : () => void onRequest()}
      >
        {sending ? t("sending") : t("magic-link-submit")}
      </Button>
    );
    if (!primary) {
      return (
        <>
          {expiredNotice}
          {requestButton}
        </>
      );
    }
    return (
      <form noValidate onSubmit={onSubmit} className="space-y-4">
        {expiredNotice}
        {children}
        {requestButton}
      </form>
    );
  }

  const canResend = countdown.secondsLeft === 0 && !sending;
  const resendLabel =
    countdown.secondsLeft > 0
      ? t("magic-link-resend-in", { seconds: countdown.secondsLeft })
      : t("magic-link-resend");

  return (
    <>
      {expiredNotice}
      <div role="status" className="space-y-4">
        <h2 className="text-base leading-snug font-medium">
          {t("magic-link-sent-title")}
        </h2>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {t("magic-link-sent", { email: sentTo, minutes: expiresInMinutes })}
        </p>
        {oauthRequest.waiting && (
          <p className="text-sm text-muted-foreground">
            {t("magic-link-restart-connection")}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={!canResend}
          onClick={() => void requestLink(sentTo)}
        >
          {resendLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          onClick={onChangeEmail}
        >
          {t("magic-link-change-email")}
        </Button>
      </div>
    </>
  );
}
